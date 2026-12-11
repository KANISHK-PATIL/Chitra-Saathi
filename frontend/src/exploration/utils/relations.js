// Relations inferred from the text of component descriptions.
//
// The vision model names connected components inside its own descriptions
// ("receives blood from the right atrium", "pumps blood into the aorta").
// Those mentions are already in the analysis; nothing was reading them.
// We read them back out here rather than asserting edges the model never
// verified. Every edge produced is marked derived and needs_review.

const STOP = new Set([
  "the", "a", "an", "of", "and", "in", "to", "from", "its", "their",
]);

const ARTICLE_TAIL = /\b(the|a|an|its|their|his|her)\s*$/;
const IN_VERBS = /\b(receives?|receiving|collects?|collecting|returns?|returning|drains?|empties?)\b/g;
const OUT_VERBS = /\b(pumps?|pumping|carries|carrying|sends?|sending|delivers?|distributes?|ejects?|flows?)\b/g;

const norm = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Last flow verb before the mention decides direction when no preposition
// settles it: "pumps it to the lungs via the pulmonary artery" is outward,
// "receives deoxygenated blood from the body via the vena cava" is inward.
const lastVerb = (before) => {
  const ins = [...before.matchAll(IN_VERBS)].map((match) => match.index);
  const outs = [...before.matchAll(OUT_VERBS)].map((match) => match.index);
  const lastIn = ins.length ? ins[ins.length - 1] : -1;
  const lastOut = outs.length ? outs[outs.length - 1] : -1;
  if (lastIn === -1 && lastOut === -1) return "out";
  return lastIn > lastOut ? "in" : "out";
};

const direction = (before) => {
  const tail = before.replace(ARTICLE_TAIL, "").trim();
  if (/\bfrom$/.test(tail)) return "in";
  if (/\b(into|to|towards|toward)$/.test(tail)) return "out";
  return lastVerb(before);
};

const sentenceFor = (description, phrase) => {
  const raw = String(description || "");
  const flat = norm(raw);
  const at = flat.indexOf(phrase);
  if (at === -1) return raw.trim();
  const start = Math.max(flat.lastIndexOf(". ", at) + 2, 0);
  let end = flat.indexOf(". ", at);
  end = end === -1 ? raw.length : end + 1;
  return raw.slice(start, end).trim();
};

export function deriveRelationsFromDescriptions(components) {
  if (!Array.isArray(components) || components.length < 2) return [];

  const matchers = components
    .map((component) => ({
      id: component.id,
      tokens: norm(component.name)
        .split(" ")
        .filter((token) => token && !STOP.has(token)),
    }))
    .filter((matcher) => matcher.tokens.length > 0)
    .sort((a, b) => b.tokens.length - a.tokens.length);

  const edges = [];
  const seen = new Set();

  components.forEach((component) => {
    const text = " " + norm(component.description) + " ";
    const claimed = [];

    matchers.forEach((matcher) => {
      if (matcher.id === component.id) return;

      // Try the full name first, then drop leading tokens so that
      // "Superior Vena Cava" still matches a description saying "vena cava".
      for (let start = 0; start < matcher.tokens.length; start += 1) {
        const fragment = matcher.tokens.slice(start).join(" ");
        if (fragment.split(" ").length === 1 && matcher.tokens.length > 1) continue;

        let at = text.indexOf(" " + fragment + " ");
        if (at === -1) at = text.indexOf(" " + fragment);
        if (at === -1) continue;
        if (claimed.some((hit) => at >= hit.at && at < hit.at + hit.fragment.length + 8)) break;

        claimed.push({ at, fragment });

        const cue = direction(text.slice(0, at));
        const from = cue === "out" ? component.id : matcher.id;
        const to = cue === "out" ? matcher.id : component.id;
        const key = [from, to].sort().join("|");
        if (seen.has(key)) break;
        seen.add(key);

        edges.push({
          id: "derived_" + from + "_" + to,
          from,
          to,
          relationship: sentenceFor(component.description, fragment),
          direction: from + "_to_" + to,
          needs_review: true,
          derived: true,
        });
        break;
      }
    });
  });

  return edges;
}
