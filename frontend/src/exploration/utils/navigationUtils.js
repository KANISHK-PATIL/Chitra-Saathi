
export function getNextComponent(components, currentIndex) {
  if (!components.length) return -1;

  return Math.min(currentIndex + 1, components.length - 1);
}

export function getPreviousComponent(components, currentIndex) {
  if (!components.length) return -1;

  return Math.max(currentIndex - 1, 0);
}

export function findComponentById(components, id) {
  return components.find(component => component.id === id) || null;
}

export function getRelatedComponents(components, component) {
  if (!component) return [];

  const relatedIds = component.relatedComponents || [];

  return relatedIds
    .map(id => findComponentById(components, id))
    .filter(Boolean);
}

export function deriveRelatedComponents(components, current) {
  if (!current) return [];

  const currentLabelIds = new Set(current.label_ids || []);
  const relatedByLabels = components.filter(
    (component) =>
      component.id !== current.id &&
      (component.label_ids || []).some((id) => currentLabelIds.has(id))
  );
  const directions = new Set(
    (current.positionDescription || "")
      .toLowerCase()
      .match(/\b(top|bottom|left|right|centre|upper|lower|anterior|posterior)\b/g) ||
      []
  );
  const relatedByPosition = components.filter((component) => {
    if (component.id === current.id || relatedByLabels.includes(component)) {
      return false;
    }
    const positionDirections =
      (component.positionDescription || "")
        .toLowerCase()
        .match(/\b(top|bottom|left|right|centre|upper|lower|anterior|posterior)\b/g) ||
      [];
    return positionDirections.some((direction) => directions.has(direction));
  });

  return [...relatedByLabels, ...relatedByPosition].slice(0, 4);
}

export function calculateProgress(index, total) {
  if (!total) return 0;

  return Math.round(((index + 1) / total) * 100);
}
