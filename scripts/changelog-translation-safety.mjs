// The source changelog's allowed inline tags are masked before translation.
// Any element markup left in the provider's response is therefore untrusted.
export function hasUnmaskedHtmlElement(value) {
  return /<\/?[a-z][^>]*>/i.test(String(value ?? ""));
}
