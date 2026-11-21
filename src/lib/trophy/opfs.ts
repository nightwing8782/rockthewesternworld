/**
 * Origin Private File System (OPFS) Storage Engine for Trophy Room
 * Stores large binary books/comics in the sandboxed browser file system for offline reading
 */

const memoryFallback = new Map<string, Blob>();
const MAX_MEMORY_FALLBACK_BYTES = 80 * 1024 * 1024; // Never hold >80MB in RAM fallback

export const isOpfsSupported = (): boolean => {
  return typeof navigator !== 'undefined' && 
         typeof navigator.storage !== 'undefined' && 
         typeof navigator.storage.getDirectory === 'function';
};

function setBoundedMemoryFallback(fileName: string, blob: Blob) {
  // Always clear previous entries so RAM never accumulates across multiple opened books
  memoryFallback.clear();
  if (blob.size <= MAX_MEMORY_FALLBACK_BYTES) {
    memoryFallback.set(fileName, blob);
  }
}

/**
 * Save a File or Blob into OPFS as `<id>.bin`
 */
export async function saveBookToOpfs(bookId: string, data: Blob | File | ArrayBuffer): Promise<boolean> {
  const fileName = `${bookId}.bin`;
  const blob = data instanceof Blob ? data : new Blob([data]);

  if (!isOpfsSupported()) {
    setBoundedMemoryFallback(fileName, blob);
    return true;
  }

  try {
    const root = await navigator.storage.getDirectory();
    const fileHandle = await root.getFileHandle(fileName, { create: true });
    if (typeof (fileHandle as any).createWritable !== 'function') {
      // Safari main thread without createWritable: keep at most 1 bounded entry in RAM
      setBoundedMemoryFallback(fileName, blob);
      return false;
    }
    const writable = await (fileHandle as any).createWritable();
    await writable.write(blob);
    await writable.close();
    memoryFallback.clear();
    return true;
  } catch (err: any) {
    // If OPFS disk quota is full, evict existing cached .bin files and retry once
    if (err?.name === 'QuotaExceededError') {
      try {
        const root = await navigator.storage.getDirectory();
        if (typeof (root as any).keys === 'function') {
          for await (const name of (root as any).keys()) {
            if (typeof name === 'string' && name.endsWith('.bin') && name !== fileName) {
              await root.removeEntry(name).catch(() => {});
              break;
            }
          }
        }
      } catch {}
    }
    console.warn(`[OPFS] Could not persist ${fileName} to OPFS:`, err?.message || err);
    setBoundedMemoryFallback(fileName, blob);
    return false;
  }
}

/**
 * Retrieve a book binary from OPFS as a Blob
 */
export async function getBookFromOpfs(bookId: string): Promise<Blob | null> {
  const fileName = `${bookId}.bin`;

  if (memoryFallback.has(fileName)) {
    return memoryFallback.get(fileName) || null;
  }

  if (!isOpfsSupported()) {
    return null;
  }

  try {
    const root = await navigator.storage.getDirectory();
    const fileHandle = await root.getFileHandle(fileName);
    const file = await fileHandle.getFile();
    return file;
  } catch {
    return null;
  }
}

/**
 * Delete a book binary from OPFS
 */
export async function deleteBookFromOpfs(bookId: string): Promise<boolean> {
  const fileName = `${bookId}.bin`;
  memoryFallback.delete(fileName);

  if (!isOpfsSupported()) return true;

  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(fileName);
    return true;
  } catch (err: any) {
    if (err.name === 'NotFoundError') {
      return true;
    }
    console.warn(`[OPFS] Could not remove ${fileName}:`, err);
    return false;
  }
}

/**
 * Check if a book exists in OPFS
 */
export async function isBookInOpfs(bookId: string): Promise<boolean> {
  const fileName = `${bookId}.bin`;
  if (memoryFallback.has(fileName)) return true;
  if (!isOpfsSupported()) return false;

  try {
    const root = await navigator.storage.getDirectory();
    await root.getFileHandle(fileName);
    return true;
  } catch {
    return false;
  }
}

/**
 * Retrieve the set of all book IDs currently stored in OPFS
 * Reads the directory once to avoid lock contention
 */
export async function getOpfsBookIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const key of memoryFallback.keys()) {
    if (key.endsWith('.bin')) {
      ids.add(key.replace('.bin', ''));
    }
  }

  if (!isOpfsSupported()) return ids;

  try {
    const root = await navigator.storage.getDirectory();
    // @ts-ignore
    if (typeof (root as any).keys === 'function') {
      // @ts-ignore
      for await (const name of (root as any).keys()) {
        if (typeof name === 'string' && name.endsWith('.bin')) {
          ids.add(name.replace('.bin', ''));
        }
      }
    }
  } catch (err) {
    console.warn('[OPFS] Error listing offline books:', err);
  }

  return ids;
}

