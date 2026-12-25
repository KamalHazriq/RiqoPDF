/** A saved web page, ready to print. Only its looks are kept: no scripts run. */
export interface WebPage {
  title: string;
  html: string;
  /** Whether it wants pictures or styles from other sites. */
  usesInternet: boolean;
}

const LEFT_OUT = "script, noscript, iframe, object, embed, base, meta[http-equiv]";

/** The name of a file in an address like "My%20page_files/logo.png?v=2". */
function fileNameIn(address: string): string {
  const name = address.split(/[?#]/)[0].split("/").pop()!;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

const isOnline = (address: string) => /^(https?:)?\/\//i.test(address);

/** Everything a page is allowed to do. Anything not in this list is refused by the browser. */
function rules(allowInternet: boolean): string {
  const sources = `data: blob:${allowInternet ? " https: http:" : ""}`;
  return `default-src 'none'; img-src ${sources}; font-src ${sources}; style-src 'unsafe-inline' ${sources}`;
}

/** `files` has the page, and any pictures and styles that were saved with it. */
export async function openWebPage(files: File[], { allowInternet, landscape }: { allowInternet: boolean; landscape: boolean }): Promise<WebPage> {
  const isPage = (file: File) => /\.html?$/i.test(file.name);
  const page = files.find(isPage)!;
  const saved = new Map(files.filter((file) => !isPage(file)).map((file) => [file.name, file]));
  const addresses = new Map<string, string>();
  let usesInternet = false;

  const localAddress = async (address: string): Promise<string> => {
    const name = fileNameIn(address);
    const file = saved.get(name);
    if (!file) {
      usesInternet ||= isOnline(address);
      // Without a base, "//example.com" would mean a file on this computer.
      return address.startsWith("//") ? `https:${address}` : address;
    }
    if (!addresses.has(name)) {
      const content = /\.css$/i.test(name) ? new Blob([await localStyles(await file.text())], { type: "text/css" }) : file;
      addresses.set(name, URL.createObjectURL(content));
    }
    return addresses.get(name)!;
  };
  /** The addresses in url(…) and @import. */
  const localStyles = async (css: string): Promise<string> => {
    const found = [...css.matchAll(/url\(\s*(['"]?)(?!data:)(.*?)\1\s*\)|@import\s+(['"])(.*?)\3/gi)];
    let result = css;
    for (const [whole, , inUrl, , imported] of found) {
      const address = inUrl ?? imported;
      result = result.replace(whole, whole.replace(address, await localAddress(address)));
    }
    return result;
  };

  const doc = new DOMParser().parseFromString(await page.text(), "text/html");
  for (const element of doc.querySelectorAll(LEFT_OUT)) element.remove();
  for (const element of doc.querySelectorAll("img[src], source[src], image[href], link[rel~=stylesheet][href]")) {
    const name = element.hasAttribute("src") ? "src" : "href";
    const address = element.getAttribute(name)!;
    if (!address.startsWith("data:")) element.setAttribute(name, await localAddress(address));
    if (saved.has(fileNameIn(address))) element.removeAttribute("srcset");
    element.removeAttribute("loading"); // Pictures further down are printed too.
  }
  for (const element of doc.querySelectorAll("style")) element.textContent = await localStyles(element.textContent);
  for (const element of doc.querySelectorAll("[style*='url(']")) element.setAttribute("style", await localStyles(element.getAttribute("style")!));

  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = rules(allowInternet);
  const look = doc.createElement("style");
  look.textContent = `@page { size: ${landscape ? "landscape" : "portrait"} } * { print-color-adjust: exact; -webkit-print-color-adjust: exact }`;
  doc.head.prepend(policy);
  doc.head.append(look);
  return { title: doc.title.trim() || page.name.replace(/\.html?$/i, ""), html: `<!DOCTYPE html>${doc.documentElement.outerHTML}`, usesInternet };
}
