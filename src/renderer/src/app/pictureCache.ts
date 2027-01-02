type Read = (hash: string) => Promise<{ png: string } | null>;

/** Reads each picture once per window, since a hash names one picture for good. */
export function pictureCache(read: Read, shaped = async (url: string) => url) {
  const pictures = new Map<string, Promise<string | null>>();
  return (hash: string): Promise<string | null> => {
    const known = pictures.get(hash);
    if (known) return known;
    const picture = read(hash)
      .then((found) => (found ? shaped(`data:image/png;base64,${found.png}`) : null))
      .catch(() => null);
    pictures.set(hash, picture);
    // A read that found nothing (an older home, a lost connection) is asked again.
    void picture.then((url) => {
      if (url === null) pictures.delete(hash);
    });
    return picture;
  };
}
