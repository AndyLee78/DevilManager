import stringsData from "@content/data/strings.ko.json";

const strings: Record<string, string> = stringsData;

export function t(key: string, params?: Record<string, string | number>): string {
  const template = strings[key];
  if (template === undefined) {
    if (import.meta.env.DEV) {
      console.warn(`missing string: ${key}`);
    }
    return key;
  }
  if (params === undefined) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}
