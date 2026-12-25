/** What JSX turns into (see jsxImportSource in tsconfig.json): React's own
 *  functions, with the texts looked up first. */
import * as React from "react/jsx-runtime";
import { localize } from "./localize";

export type { JSX } from "react/jsx-runtime";
export const Fragment = React.Fragment;
export const jsx: typeof React.jsx = (type, props, key) => React.jsx(type, localize(type, props as never), key);
export const jsxs: typeof React.jsxs = (type, props, key) => React.jsxs(type, localize(type, props as never), key);
