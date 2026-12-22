import { components } from "@brianhung/docs-ui/mdx";
import type * as React from "react";
import { usage } from "./readme";

const Code = components.Code as React.FC<{ title: string; code: string }>;

export const Usage = () => <Code title="usage.js" code={usage} />;
