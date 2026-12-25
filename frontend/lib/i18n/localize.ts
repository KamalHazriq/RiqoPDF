import { isTranslating, translate } from "./translate";

const TEXT_PROPS = ["aria-label", "title", "placeholder", "alt", "label"];

type Props = Record<string, unknown>;

const isText = (child: unknown): child is string | number => typeof child === "string" || typeof child === "number";

/** Texts next to each other are one sentence, such as "Page ", 3, " of ", 9. */
function localizeChildren(children: unknown[]): unknown[] {
  const localized: unknown[] = [];
  for (let i = 0; i < children.length; ) {
    let end = i;
    while (end < children.length && (isText(children[end]) || children[end] == null || typeof children[end] === "boolean")) end++;
    if (end === i) {
      localized.push(children[i++]);
      continue;
    }
    const run = children.slice(i, end);
    const text = run.filter(isText).join("");
    const translated = translate(text);
    // The same number of children, so each keeps its place.
    localized.push(...(translated === text ? run : [translated, ...run.slice(1).map(() => null)]));
    i = end;
  }
  return localized;
}

/** The props of an element with its texts in the current language. Anything
 *  inside translate="no" is the user's own, such as the name of a file. */
export function localize(type: unknown, props: Props): Props {
  if (!isTranslating() || props.translate === "no") return props;
  const { children } = props;
  let changed: Props | undefined;
  if (typeof children === "string") {
    const translated = translate(children);
    if (translated !== children) changed = { ...props, children: translated };
  } else if (Array.isArray(children) && children.some(isText)) {
    changed = { ...props, children: localizeChildren(children) };
  }
  if (typeof type === "string") {
    for (const name of TEXT_PROPS) {
      const text = props[name];
      if (typeof text === "string") changed = { ...(changed ?? props), [name]: translate(text) };
    }
  }
  return changed ?? props;
}
