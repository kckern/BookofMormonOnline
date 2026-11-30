import { replaceNumbers } from "src/models/Utils";

// A person/place token's label comes from the description markup
// ({Mosiah<sup>2</sup>|mosiah2}) and is rendered as text, so entity pages
// printed "Mosiah<sup>2</sup>" literally. Turn a <sup>n</sup> into the
// superscript digit the rest of the site uses (Nephi¹) and drop any other tag.
export default function tokenLabel(label) {
  if (!label) return "";
  return String(label)
    .replace(/<sup>\s*([^<]*?)\s*<\/sup>/gi, (_, d) => replaceNumbers(d))
    .replace(/<[^>]*>/g, "");
}
