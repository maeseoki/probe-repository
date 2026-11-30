import YAML from "yaml";
import {
  SectionUnitFrontmatterSchema,
  type SectionUnitFrontmatter,
} from "./schemas.js";

export interface ParsedMarkdownUnit {
  frontmatter: SectionUnitFrontmatter;
  body: string;
}

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

export function parseMarkdownUnit(rawMarkdown: string): ParsedMarkdownUnit {
  const match = rawMarkdown.match(FRONTMATTER_REGEX);
  if (!match) {
    throw new Error("Markdown unit is missing YAML frontmatter delimited by ---");
  }
  const yamlBlock = match[1] ?? "";
  const body = (match[2] ?? "").replace(/^\r?\n+/, "");
  const parsedYaml = YAML.parse(yamlBlock);
  const frontmatter = SectionUnitFrontmatterSchema.parse(parsedYaml);
  return { frontmatter, body };
}

export function serializeMarkdownUnit(
  frontmatter: SectionUnitFrontmatter,
  body: string,
): string {
  const validated = SectionUnitFrontmatterSchema.parse(frontmatter);
  const yamlText = YAML.stringify(validated, {
    lineWidth: 100,
    defaultStringType: "QUOTE_DOUBLE",
    defaultKeyType: "PLAIN",
  }).trimEnd();
  const cleanBody = body.replace(/^\r?\n+/, "").trimEnd();
  return `---\n${yamlText}\n---\n\n${cleanBody}\n`;
}
