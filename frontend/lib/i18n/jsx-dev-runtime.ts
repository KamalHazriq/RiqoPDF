/** The same as jsx-runtime.ts, for `npm run dev`. */
import * as React from "react/jsx-dev-runtime";
import { localize } from "./localize";

export type { JSX } from "react/jsx-dev-runtime";
export const Fragment = React.Fragment;
export const jsxDEV: typeof React.jsxDEV = (type, props, ...rest) => React.jsxDEV(type, localize(type, props as never), ...rest);
