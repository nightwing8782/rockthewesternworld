import JSZip from 'jszip';
import { TrophyBook } from '@/types/trophy';
import { IMAGE_EXTENSIONS } from './epubImageExtractor';

/**
 * Checks whether a publication should be rendered using the native image spread engine (CbzReader)
 * rather than ePub.js reflowable text engine or PdfReader.
 *
 * Criteria:
 * 1. PDFs ALWAYS return false (must be rendered by PdfReader).
 * 2. CBZ / CBR archive formats return true.
 * 3. EPUBs are inspected structurally:
 *    - Returns true if OPF metadata/spine explicitly declares `pre-paginated` fixed-layout.
 *    - Returns true ONLY if spine XHTML items are image wrappers with minimal prose text
 *      (prevents illustrated Cookbooks, Reference books, and prose Novels from being misrouted to CbzReader).
 */
export async function isImagePublication(fileBlob: Blob, book: TrophyBook): Promise<boolean> {
  // 1. PDFs must ALWAYS use PdfReader, never CbzReader
  if (book.format === 'pdf') {
    return false;
  }

  // Check magic bytes for %PDF header just in case format metadata was mislabeled
  try {
    if (fileBlob && fileBlob.size >= 4) {
      const headerBuf = await fileBlob.slice(0, 4).arrayBuffer();
      const headerBytes = new Uint8Array(headerBuf);
      // '%PDF' = 0x25 0x50 0x44 0x46
      if (
        headerBytes[0] === 0x25 &&
        headerBytes[1] === 0x50 &&
        headerBytes[2] === 0x44 &&
        headerBytes[3] === 0x46
      ) {
        return false;
      }
    }
  } catch {}

  // 2. Native comic archive formats
  if (book.format === 'cbz' || (book.format as any) === 'cbr') {
    return true;
  }

  // 3. Structural inspection for EPUB files
  if (book.format === 'epub') {
    try {
      const zip = new JSZip();
      const loadedZip = await zip.loadAsync(fileBlob);

      // Locate OPF file
      let opfPath = '';
      const containerFile = loadedZip.file('META-INF/container.xml');
      if (containerFile) {
        const cXml = await containerFile.async('text');
        const match = cXml.match(/full-path\s*=\s*["']([^"']+)["']/i);
        if (match) opfPath = match[1].trim();
      }
      if (!opfPath) {
        const opfs = loadedZip.file(/\.opf$/i);
        if (opfs.length > 0) opfPath = opfs[0].name;
      }

      if (opfPath) {
        const opfFile = loadedZip.file(opfPath);
        if (opfFile) {
          const opfXml = await opfFile.async('text');
          const lowerXml = opfXml.toLowerCase();

          // Explicit EPUB 3 fixed-layout / pre-paginated declaration in metadata or spine
          if (
            lowerXml.includes('pre-paginated') ||
            lowerXml.includes('rendition:layout-pre-paginated')
          ) {
            return true;
          }
        }
      }

      // Inspect XHTML files in the archive to distinguish fixed-image manga/comics
      // from prose novels, cookbooks, and reference books with illustrations
      const xhtmlEntries = loadedZip.file(/\.(xhtml|html|htm)$/i);
      const imageEntries = loadedZip.file(IMAGE_EXTENSIONS);

      if (imageEntries.length < 5) {
        return false;
      }

      if (xhtmlEntries.length > 0) {
        // Sample up to 12 content XHTML files (skipping tiny cover/nav wrappers if there are many files)
        const sampleCount = Math.min(12, xhtmlEntries.length);
        const step = Math.max(1, Math.floor(xhtmlEntries.length / sampleCount));
        let totalTextChars = 0;
        let pagesWithImages = 0;
        let sampledPages = 0;

        for (let i = 0; i < xhtmlEntries.length && sampledPages < sampleCount; i += step) {
          const rawHtml = await xhtmlEntries[i].async('text');
          sampledPages++;

          if (/<img\b|<image\b|<svg\b/i.test(rawHtml)) {
            pagesWithImages++;
          }

          // Strip head, style, script, and all HTML tags to measure actual readable prose
          const bodyOnly = rawHtml
            .replace(/<head[\s\S]*?<\/head>/gi, '')
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&[a-zA-Z0-9#]+;/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

          totalTextChars += bodyOnly.length;
        }

        const avgCharsPerPage = sampledPages > 0 ? totalTextChars / sampledPages : 0;

        // If sampled XHTML chapters have substantial readable text (e.g. > 250 chars avg or > 1800 chars total),
        // it is a reflowable prose/cookbook/reference book and MUST open in EpubReader.
        if (avgCharsPerPage > 250 || totalTextChars > 1800) {
          return false;
        }

        // If XHTML pages have minimal text AND most pages wrap an image, it's a manga/comic image EPUB
        if (pagesWithImages >= sampledPages * 0.6 && imageEntries.length >= 8) {
          return true;
        }
      } else if (imageEntries.length >= 8) {
        // Archive of pure images with no XHTML chapters
        return true;
      }
    } catch (e) {
      console.warn('[detectPublicationType] Error inspecting EPUB archive:', e);
    }
  }

  return false;
}
