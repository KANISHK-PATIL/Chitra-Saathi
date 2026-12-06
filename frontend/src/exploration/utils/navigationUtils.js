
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

export function calculateProgress(index, total) {
  if (!total) return 0;

  return Math.round(((index + 1) / total) * 100);
}
