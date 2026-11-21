'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import JSZip from 'jszip';
import { AlertTriangle, Loader2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useSwipeGestures } from '@/hooks/useSwipeGestures';
import { ReaderSettings } from '@/types/trophy';

interface EpubReaderProps {
  fileBlob: Blob;
  initialCfi?: string | null;
  currentPage?: number;
  onPageChange?: (page: number, totalPages: number) => void;
  onProgressUpdate: (percent: number, cfi: string, page: number, totalPages: number) => void;
  onToggleHUD: () => void;
  settings: ReaderSettings;
  bookMedium?: string;
}

interface SpineSection {
  index: number;
  id: string;
  href: string;
  fullPath: string;
  mediaType: string;
}

function normalizeZipPath(p: string): string {
  const clean = p.replace(/\\/g, '/').split('#')[0].split('?')[0].trim();
  const parts = clean.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

function resolveRelativeZipPath(baseFilePath: string, relativeHref: string): string {
  const lastSlash = baseFilePath.lastIndexOf('/');
  const baseDir = lastSlash >= 0 ? baseFilePath.slice(0, lastSlash) : '';
  let decodedHref = relativeHref;
  try {
    decodedHref = decodeURIComponent(relativeHref);
  } catch {}
  const cleanRel = decodedHref.split('#')[0].split('?')[0].trim();
  if (!cleanRel) return '';
  if (cleanRel.startsWith('/')) {
    return normalizeZipPath(cleanRel.slice(1));
  }
  return normalizeZipPath(baseDir ? `${baseDir}/${cleanRel}` : cleanRel);
}

function getMimeTypeForPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'avif') return 'image/avif';
  if (ext === 'bmp') return 'image/bmp';
  return 'image/jpeg';
}

export default function EpubReader({
  fileBlob,
  initialCfi,
  currentPage = 1,
  onProgressUpdate,
  onToggleHUD,
  settings,
}: EpubReaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const zipRef = useRef<JSZip | null>(null);
  const zipLookupRef = useRef<Map<string, JSZip.JSZipObject>>(new Map());
  const basenameLookupRef = useRef<Map<string, JSZip.JSZipObject>>(new Map());
  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());

  const [spineSections, setSpineSections] = useState<SpineSection[]>([]);
  const [activeSectionIndex, setActiveSectionIndex] = useState<number>(1);
  const [sectionHtml, setSectionHtml] = useState<string>('');
  const [sectionTitle, setSectionTitle] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [renderingSection, setRenderingSection] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [subPageInfo, setSubPageInfo] = useState<{ current: number; total: number }>({ current: 1, total: 1 });

  const isRtl = settings.readingDirection === 'rtl';
  const lastReportedSectionRef = useRef<number>(1);

  // Revoke all allocated Blob URLs on unmount
  const revokeAllBlobUrls = useCallback(() => {
    blobUrlCacheRef.current.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    });
    blobUrlCacheRef.current.clear();
  }, []);

  // Look up a file inside the EPUB zip archive with case-insensitive & basename fallback
  const findZipEntry = useCallback((targetPath: string): JSZip.JSZipObject | null => {
    if (!targetPath) return null;
    const norm = normalizeZipPath(targetPath);
    const exact = zipLookupRef.current.get(norm) || zipLookupRef.current.get(norm.toLowerCase());
    if (exact) return exact;

    try {
      const dec = normalizeZipPath(decodeURIComponent(norm));
      const decMatch = zipLookupRef.current.get(dec) || zipLookupRef.current.get(dec.toLowerCase());
      if (decMatch) return decMatch;
    } catch {}

    const base = norm.split('/').pop()?.toLowerCase() || '';
    if (base && basenameLookupRef.current.has(base)) {
      return basenameLookupRef.current.get(base) || null;
    }
    return null;
  }, []);

  // Create or retrieve cached Blob URL for an embedded image/resource
  const getAssetBlobUrl = useCallback(
    async (resolvedPath: string): Promise<string | null> => {
      if (!resolvedPath) return null;
      const entry = findZipEntry(resolvedPath);
      if (!entry) return null;

      if (blobUrlCacheRef.current.has(entry.name)) {
        return blobUrlCacheRef.current.get(entry.name)!;
      }

      try {
        const buf = await entry.async('arraybuffer');
        const mime = getMimeTypeForPath(entry.name);
        const url = URL.createObjectURL(new Blob([buf], { type: mime }));
        blobUrlCacheRef.current.set(entry.name, url);
        return url;
      } catch {
        return null;
      }
    },
    [findZipEntry]
  );

  // 1. Parse EPUB Archive & Build Spine on fileBlob load
  useEffect(() => {
    let isCancelled = false;

    async function loadEpubArchive() {
      if (!fileBlob) return;
      setLoading(true);
      setError(null);
      revokeAllBlobUrls();
      zipLookupRef.current.clear();
      basenameLookupRef.current.clear();

      try {
        const zip = new JSZip();
        const loadedZip = await zip.loadAsync(fileBlob);
        if (isCancelled) return;

        zipRef.current = loadedZip;

        // Build case-insensitive & basename maps for resilient asset lookup
        loadedZip.forEach((relPath, fileObj) => {
          if (!fileObj.dir) {
            const norm = normalizeZipPath(relPath);
            zipLookupRef.current.set(norm, fileObj);
            zipLookupRef.current.set(norm.toLowerCase(), fileObj);
            const base = norm.split('/').pop()?.toLowerCase();
            if (base && !basenameLookupRef.current.has(base)) {
              basenameLookupRef.current.set(base, fileObj);
            }
          }
        });

        // 1. Locate OPF package file via META-INF/container.xml
        let opfPath = '';
        const containerEntry = findZipEntry('META-INF/container.xml');
        if (containerEntry) {
          const containerXml = await containerEntry.async('text');
          const match = containerXml.match(/full-path\s*=\s*["']([^"']+)["']/i);
          if (match && match[1]) {
            opfPath = normalizeZipPath(match[1]);
          }
        }

        if (!opfPath) {
          const opfCandidates = loadedZip.file(/\.opf$/i);
          if (opfCandidates.length > 0) {
            opfPath = normalizeZipPath(opfCandidates[0].name);
          }
        }

        const sections: SpineSection[] = [];

        if (opfPath) {
          const opfEntry = findZipEntry(opfPath);
          if (opfEntry) {
            const opfXml = await opfEntry.async('text');
            const parser = new DOMParser();
            const opfDoc = parser.parseFromString(opfXml, 'text/xml');

            // Parse <manifest> items
            const manifestMap = new Map<string, { href: string; mediaType: string }>();
            const itemEls = Array.from(opfDoc.getElementsByTagName('*')).filter(
              (el) => el.localName === 'item'
            );

            for (const itemEl of itemEls) {
              const id = itemEl.getAttribute('id') || '';
              const href = itemEl.getAttribute('href') || '';
              const mediaType = (itemEl.getAttribute('media-type') || '').toLowerCase();
              if (id && href) {
                manifestMap.set(id, { href, mediaType });
              }
            }

            // Parse <spine> itemrefs in reading order
            const itemrefEls = Array.from(opfDoc.getElementsByTagName('*')).filter(
              (el) => el.localName === 'itemref'
            );

            for (const refEl of itemrefEls) {
              const idref = refEl.getAttribute('idref') || '';
              const linear = refEl.getAttribute('linear');
              if (linear === 'no' && itemrefEls.length > 3) continue;

              const manifestItem = manifestMap.get(idref);
              if (manifestItem) {
                const resolvedFull = resolveRelativeZipPath(opfPath, manifestItem.href);
                if (findZipEntry(resolvedFull)) {
                  sections.push({
                    index: sections.length + 1,
                    id: idref,
                    href: manifestItem.href,
                    fullPath: resolvedFull,
                    mediaType: manifestItem.mediaType,
                  });
                }
              }
            }
          }
        }

        // Fallback if OPF spine was empty or non-standard: gather all HTML/XHTML files sorted naturally
        if (sections.length === 0) {
          const htmlEntries: string[] = [];
          loadedZip.forEach((relPath, fileObj) => {
            if (!fileObj.dir && /\.(xhtml|html|htm)$/i.test(relPath) && !relPath.includes('__MACOSX')) {
              htmlEntries.push(normalizeZipPath(relPath));
            }
          });
          htmlEntries.sort((a, b) =>
            a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
          );
          htmlEntries.forEach((p, idx) => {
            sections.push({
              index: idx + 1,
              id: `section-${idx + 1}`,
              href: p,
              fullPath: p,
              mediaType: 'application/xhtml+xml',
            });
          });
        }

        if (sections.length === 0) {
          throw new Error('No readable chapters or sections found inside this EPUB archive.');
        }

        if (isCancelled) return;

        setSpineSections(sections);

        // Determine initial chapter index from saved progress
        let startIdx = Math.min(Math.max(1, currentPage || 1), sections.length);
        if (initialCfi && initialCfi.startsWith('section:')) {
          const parsedSec = parseInt(initialCfi.replace('section:', ''), 10);
          if (!isNaN(parsedSec) && parsedSec >= 1 && parsedSec <= sections.length) {
            startIdx = parsedSec;
          }
        }

        lastReportedSectionRef.current = startIdx;
        setActiveSectionIndex(startIdx);
        setLoading(false);
      } catch (err: any) {
        if (!isCancelled) {
          console.error('[EpubReader] Error loading EPUB archive:', err);
          setError(err.message || 'Failed to parse EPUB archive.');
          setLoading(false);
        }
      }
    }

    loadEpubArchive();

    return () => {
      isCancelled = true;
      revokeAllBlobUrls();
      zipRef.current = null;
      zipLookupRef.current.clear();
      basenameLookupRef.current.clear();
    };
  }, [fileBlob, findZipEntry, revokeAllBlobUrls]);

  // Sync external page slider changes from ReaderHUD
  useEffect(() => {
    if (spineSections.length === 0 || !currentPage) return;
    if (currentPage !== lastReportedSectionRef.current && currentPage >= 1 && currentPage <= spineSections.length) {
      lastReportedSectionRef.current = currentPage;
      setActiveSectionIndex(currentPage);
    }
  }, [currentPage, spineSections.length]);

  // 2. Render Active Spine Section & Lazily Resolve Its Embedded Images
  useEffect(() => {
    if (spineSections.length === 0) return;
    let isCancelled = false;

    async function loadActiveSection() {
      const section = spineSections[activeSectionIndex - 1] || spineSections[0];
      if (!section) return;

      setRenderingSection(true);

      try {
        const entry = findZipEntry(section.fullPath);
        if (!entry) {
          setSectionHtml('<p><em>Section could not be loaded.</em></p>');
          setRenderingSection(false);
          return;
        }

        // Direct image in spine
        if (section.mediaType.startsWith('image/')) {
          const imgUrl = await getAssetBlobUrl(section.fullPath);
          if (!isCancelled) {
            setSectionTitle(`Page ${activeSectionIndex}`);
            setSectionHtml(
              imgUrl
                ? `<div class="epub-single-image-wrap"><img src="${imgUrl}" alt="Page ${activeSectionIndex}" /></div>`
                : '<p>Image unavailable</p>'
            );
            setRenderingSection(false);
          }
          return;
        }

        const rawHtml = await entry.async('text');
        if (isCancelled) return;

        // Parse as forgiving HTML so malformed XHTML entities or self-closing tags never fail
        const parser = new DOMParser();
        const doc = parser.parseFromString(rawHtml, 'text/html');

        // Extract chapter title if available
        const headingEl = doc.querySelector('h1, h2, h3, title');
        const extractedTitle = headingEl?.textContent?.trim() || '';
        setSectionTitle(
          extractedTitle && extractedTitle.toLowerCase() !== 'unknown'
            ? extractedTitle.slice(0, 80)
            : `Chapter ${activeSectionIndex} of ${spineSections.length}`
        );

        // Remove dangerous or non-visual elements
        doc.querySelectorAll('script, style, link, meta, base, iframe, object, embed').forEach((el) => el.remove());

        // Resolve all <img> tags to Blob URLs
        const imgElements = Array.from(doc.querySelectorAll('img'));
        await Promise.all(
          imgElements.map(async (imgEl) => {
            const rawSrc =
              imgEl.getAttribute('src') ||
              imgEl.getAttribute('data-src') ||
              imgEl.getAttribute('xlink:href') ||
              '';
            if (!rawSrc || rawSrc.startsWith('data:') || rawSrc.startsWith('http')) return;

            const resolvedPath = resolveRelativeZipPath(section.fullPath, rawSrc);
            const blobUrl = await getAssetBlobUrl(resolvedPath);
            if (blobUrl) {
              imgEl.setAttribute('src', blobUrl);
              imgEl.removeAttribute('srcset');
            } else {
              imgEl.style.display = 'none';
            }
          })
        );

        // Resolve all SVG <image> tags to Blob URLs and convert to responsive <img> or valid SVG
        const svgImageElements = Array.from(doc.querySelectorAll('image'));
        await Promise.all(
          svgImageElements.map(async (svgImg) => {
            const rawHref =
              svgImg.getAttribute('xlink:href') ||
              svgImg.getAttribute('href') ||
              '';
            if (!rawHref || rawHref.startsWith('data:') || rawHref.startsWith('http')) return;

            const resolvedPath = resolveRelativeZipPath(section.fullPath, rawHref);
            const blobUrl = await getAssetBlobUrl(resolvedPath);
            if (blobUrl) {
              svgImg.setAttribute('href', blobUrl);
              svgImg.setAttribute('xlink:href', blobUrl);
            }
          })
        );

        // Rewrite internal <a href="..."> links with data-epub-href so TOC clicks navigate chapters
        doc.querySelectorAll('a[href]').forEach((aEl) => {
          const rawHref = aEl.getAttribute('href') || '';
          if (!rawHref || rawHref.startsWith('http://') || rawHref.startsWith('https://') || rawHref.startsWith('mailto:')) {
            aEl.setAttribute('target', '_blank');
            aEl.setAttribute('rel', 'noopener noreferrer');
            return;
          }
          const resolvedTarget = resolveRelativeZipPath(section.fullPath, rawHref);
          if (resolvedTarget) {
            aEl.setAttribute('data-epub-target', resolvedTarget);
            aEl.setAttribute('href', '#');
          }
        });

        if (isCancelled) return;

        const bodyHtml = doc.body ? doc.body.innerHTML : rawHtml;
        setSectionHtml(bodyHtml);
        setRenderingSection(false);

        // Reset scroll container to top of new chapter
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = 0;
        }

        // Report progress
        const total = spineSections.length;
        const percent = Math.min(100, Math.round((activeSectionIndex / total) * 100));
        lastReportedSectionRef.current = activeSectionIndex;
        onProgressUpdate(percent, `section:${activeSectionIndex}`, activeSectionIndex, total);
      } catch (err: any) {
        if (!isCancelled) {
          console.warn('[EpubReader] Error rendering section:', err);
          setSectionHtml('<p><em>Unable to format this section. Use the next arrow to continue.</em></p>');
          setRenderingSection(false);
        }
      }
    }

    loadActiveSection();

    return () => {
      isCancelled = true;
    };
  }, [activeSectionIndex, spineSections, findZipEntry, getAssetBlobUrl, onProgressUpdate]);

  // Compute sub-page position within the active chapter on scroll/resize
  const updateSubPageMetrics = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const viewportH = Math.max(1, el.clientHeight - 48);
    const totalSubPages = Math.max(1, Math.ceil((el.scrollHeight - 24) / viewportH));
    const currentSubPage = Math.min(totalSubPages, Math.max(1, Math.floor((el.scrollTop + viewportH * 0.4) / viewportH) + 1));
    setSubPageInfo({ current: currentSubPage, total: totalSubPages });
  }, []);

  useEffect(() => {
    const timer = setTimeout(updateSubPageMetrics, 120);
    return () => clearTimeout(timer);
  }, [sectionHtml, settings.fontSize, settings.fontFamily, updateSubPageMetrics]);

  // Step forward: scroll down one screen within current chapter, or advance to next chapter
  const nextPage = useCallback(() => {
    const el = scrollContainerRef.current;
    if (el) {
      const remainingScroll = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (remainingScroll > 36) {
        const step = Math.max(200, el.clientHeight - 64);
        el.scrollBy({ top: step, behavior: 'smooth' });
        setTimeout(updateSubPageMetrics, 220);
        return;
      }
    }

    if (activeSectionIndex < spineSections.length) {
      setActiveSectionIndex((prev) => Math.min(spineSections.length, prev + 1));
    }
  }, [activeSectionIndex, spineSections.length, updateSubPageMetrics]);

  // Step backward: scroll up one screen within current chapter, or step to previous chapter
  const prevPage = useCallback(() => {
    const el = scrollContainerRef.current;
    if (el && el.scrollTop > 24) {
      const step = Math.max(200, el.clientHeight - 64);
      el.scrollBy({ top: -step, behavior: 'smooth' });
      setTimeout(updateSubPageMetrics, 220);
      return;
    }

    if (activeSectionIndex > 1) {
      setActiveSectionIndex((prev) => Math.max(1, prev - 1));
    }
  }, [activeSectionIndex, updateSubPageMetrics]);

  // Handle clicks inside chapter content (internal TOC links vs 3-zone tap navigation)
  const handleContentClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Check if user clicked an internal EPUB link (e.g. Table of Contents)
      const linkEl = target.closest('a[data-epub-target]') as HTMLAnchorElement | null;
      if (linkEl) {
        e.preventDefault();
        e.stopPropagation();
        const targetPath = linkEl.getAttribute('data-epub-target') || '';
        if (targetPath) {
          const targetIdx = spineSections.findIndex(
            (s) =>
              s.fullPath.toLowerCase() === targetPath.toLowerCase() ||
              s.fullPath.toLowerCase().endsWith(targetPath.toLowerCase())
          );
          if (targetIdx >= 0) {
            setActiveSectionIndex(targetIdx + 1);
            return;
          }
        }
      }

      if (target.closest('a, button, input, select, textarea')) return;

      // Ignore click if user is highlighting/selecting text
      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) return;

      const rect = containerRef.current?.getBoundingClientRect();
      const relX = rect ? e.clientX - rect.left : e.clientX;
      const totalW = rect?.width || window.innerWidth;

      if (relX < totalW * 0.25) {
        if (isRtl) nextPage();
        else prevPage();
      } else if (relX > totalW * 0.75) {
        if (isRtl) prevPage();
        else nextPage();
      } else {
        onToggleHUD();
      }
    },
    [isRtl, nextPage, prevPage, onToggleHUD, spineSections]
  );

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        if (isRtl) prevPage();
        else nextPage();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        if (isRtl) nextPage();
        else prevPage();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [nextPage, prevPage, isRtl]);

  // Swipe gestures for touch devices
  useSwipeGestures(containerRef, {
    onSwipeLeft: () => (isRtl ? prevPage() : nextPage()),
    onSwipeRight: () => (isRtl ? nextPage() : prevPage()),
  });

  // Theme colors & typography
  const themeBg =
    settings.epubTheme === 'dark'
      ? '#161412'
      : settings.epubTheme === 'sepia'
      ? '#F4ECD8'
      : '#FAF8F5';
  const themeFg =
    settings.epubTheme === 'dark'
      ? '#E7E5E4'
      : settings.epubTheme === 'sepia'
      ? '#3D3222'
      : '#1C1917';
  const themeBorder =
    settings.epubTheme === 'dark'
      ? 'border-stone-800'
      : settings.epubTheme === 'sepia'
      ? 'border-[#DFD3B8]'
      : 'border-stone-200';
  const fontFamily =
    settings.fontFamily === 'sans'
      ? 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
      : '"Cormorant Garamond", Georgia, Cambria, "Times New Roman", Times, serif';
  const baseFontSizePx = Math.round(19 * ((settings.fontSize || 100) / 100));

  if (loading) {
    return (
      <div
        className="w-full h-[100dvh] flex flex-col items-center justify-center gap-3"
        style={{ backgroundColor: themeBg, color: themeFg }}
      >
        <Loader2 className="w-9 h-9 animate-spin text-amber-600" />
        <p className="text-xs font-mono uppercase tracking-widest opacity-70">
          Opening EPUB Publication...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className="w-full h-[100dvh] flex flex-col items-center justify-center p-6 text-center gap-3"
        style={{ backgroundColor: themeBg, color: themeFg }}
      >
        <AlertTriangle className="w-10 h-10 text-red-500" />
        <h3 className="text-base font-bold">Unable to Open EPUB</h3>
        <p className="text-xs opacity-75 max-w-md">{error}</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onClick={handleContentClick}
      className="relative w-full h-[100dvh] flex flex-col overflow-hidden transition-colors duration-200"
      style={{ backgroundColor: themeBg, color: themeFg }}
    >
      {/* Top Subtle Running Header */}
      <div
        className={`shrink-0 px-6 py-2.5 border-b ${themeBorder} flex items-center justify-between text-[11px] font-mono uppercase tracking-wider opacity-70 select-none`}
      >
        <span className="truncate max-w-[65%]">{sectionTitle}</span>
        <span>
          Sec {activeSectionIndex}/{spineSections.length}
          {subPageInfo.total > 1 ? ` · Pg ${subPageInfo.current}/${subPageInfo.total}` : ''}
        </span>
      </div>

      {/* Main Scrollable & Paginated Chapter Reading Surface */}
      <div
        ref={scrollContainerRef}
        onScroll={updateSubPageMetrics}
        className="flex-1 w-full overflow-y-auto overflow-x-hidden px-5 sm:px-12 md:px-16 py-8 sm:py-10 scroll-smooth select-text"
        style={{
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-y',
        }}
      >
        <div
          className="max-w-3xl mx-auto pb-24 epub-chapter-content"
          style={{
            fontFamily,
            fontSize: `${baseFontSizePx}px`,
            lineHeight: 1.72,
            color: themeFg,
            direction: isRtl ? 'rtl' : 'ltr',
          }}
        >
          {renderingSection ? (
            <div className="py-24 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-amber-600 opacity-60" />
            </div>
          ) : (
            <div dangerouslySetInnerHTML={{ __html: sectionHtml }} />
          )}

          {/* End-of-Chapter Next / Prev Controls */}
          {!renderingSection && spineSections.length > 1 && (
            <div
              className={`mt-14 pt-6 border-t ${themeBorder} flex items-center justify-between gap-4 select-none`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                disabled={activeSectionIndex <= 1}
                onClick={() => setActiveSectionIndex((p) => Math.max(1, p - 1))}
                className="px-4 py-2 rounded-xl border border-current/20 text-xs font-mono uppercase tracking-wider inline-flex items-center gap-1.5 disabled:opacity-30 hover:bg-black/5 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous Section</span>
              </button>

              <span className="text-xs font-mono opacity-60">
                {activeSectionIndex} / {spineSections.length}
              </span>

              <button
                type="button"
                disabled={activeSectionIndex >= spineSections.length}
                onClick={() => setActiveSectionIndex((p) => Math.min(spineSections.length, p + 1))}
                className="px-4 py-2 rounded-xl border border-current/20 text-xs font-mono uppercase tracking-wider inline-flex items-center gap-1.5 disabled:opacity-30 hover:bg-black/5 transition-colors cursor-pointer"
              >
                <span>Next Section</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Scoped Typography & Image Rules for EPUB Content */}
      <style jsx global>{`
        .epub-chapter-content p {
          margin-bottom: 1.15em;
        }
        .epub-chapter-content h1,
        .epub-chapter-content h2,
        .epub-chapter-content h3,
        .epub-chapter-content h4 {
          font-weight: 700;
          line-height: 1.3;
          margin-top: 1.4em;
          margin-bottom: 0.65em;
        }
        .epub-chapter-content h1 {
          font-size: 1.6em;
        }
        .epub-chapter-content h2 {
          font-size: 1.35em;
        }
        .epub-chapter-content h3 {
          font-size: 1.15em;
        }
        .epub-chapter-content img,
        .epub-chapter-content svg {
          max-width: 100% !important;
          height: auto !important;
          max-height: 82vh !important;
          object-fit: contain;
          display: block;
          margin: 1.25rem auto;
          border-radius: 4px;
        }
        .epub-chapter-content table {
          width: 100%;
          border-collapse: collapse;
          margin: 1.25em 0;
          font-size: 0.9em;
        }
        .epub-chapter-content th,
        .epub-chapter-content td {
          border: 1px solid rgba(120, 113, 108, 0.3);
          padding: 0.5em 0.75em;
        }
        .epub-chapter-content blockquote {
          border-left: 3px solid rgba(180, 83, 9, 0.5);
          padding-left: 1rem;
          margin: 1.25em 0;
          font-style: italic;
        }
        .epub-chapter-content a {
          color: #b45309;
          text-decoration: underline;
          text-underline-offset: 2px;
        }
        .epub-chapter-content ul,
        .epub-chapter-content ol {
          padding-left: 1.5em;
          margin-bottom: 1.15em;
        }
        .epub-chapter-content li {
          margin-bottom: 0.35em;
        }
      `}</style>
    </div>
  );
}
