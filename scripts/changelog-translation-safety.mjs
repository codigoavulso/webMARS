// The source changelog's allowed inline tags are masked before translation.
// Element markup and comment openers left in the provider's response are untrusted.
export function hasUnmaskedHtmlElement(value) {
  return /<\/?[a-z][^>]*>|<!--/i.test(String(value ?? ""));
}
