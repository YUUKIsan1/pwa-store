export type DesktopBrowser = "chrome" | "edge" | "safari";
export type GuideChoice = "iphone" | "android" | DesktopBrowser | "other";

// Only a hint for selecting instructions. Never infer installability from the store's browser.
export function suggestGuide(ua: string, touchPoints: number, standalone: boolean): GuideChoice {
  if (standalone || /; wv\)|FBAN|FBAV|Instagram|Line\/|MicroMessenger|SamsungBrowser|OPR\/|DuckDuckGo|Vivaldi/i.test(ua)) {
    return "other";
  }
  const safari = /Version\/\d.*Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|Chrome\//.test(ua);
  if (/iPhone/.test(ua)) return safari ? "iphone" : "other";
  if (/iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "other";
  if (/Android/.test(ua)) {
    return /Chrome\/\d/.test(ua) && !/EdgA\/|Version\//.test(ua) ? "android" : "other";
  }
  if (/Mobile/.test(ua) || !/Windows NT|Macintosh|X11|CrOS/.test(ua)) return "other";
  if (/Edg\//.test(ua)) return "edge";
  if (/Chrome\/\d/.test(ua)) return "chrome";
  return safari && /Macintosh/.test(ua) ? "safari" : "other";
}
