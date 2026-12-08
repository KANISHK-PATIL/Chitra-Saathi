const NO_PATH_MESSAGE = "No path was found in the available diagram data.";

class GraphError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function reviewWarning(itemType, item) {
  if (!item.needs_review) {
    return null;
  }
  return `This ${itemType} is marked as needing review and is not verified.`;
}

function componentSummary(component) {
  return {
    ...component,
    review_warning: reviewWarning("component", component),
  };
}

function createGraph(analysis) {
  if (
    !isObject(analysis)
    || analysis.schema_version !== "1.0"
    || !Array.isArray(analysis.components)
    || !Array.isArray(analysis.connections)
  ) {
    throw new GraphError(400, "invalid_analysis", "A valid schema_version 1.0 analysis is required.");
  }

  const componentsById = new Map();
  const outgoingById = new Map();
  const incomingById = new Map();

  for (const component of analysis.components) {
    if (
      !isObject(component)
      || typeof component.id !== "string"
      || !component.id.trim()
      || typeof component.name !== "string"
      || !component.name.trim()
    ) {
      throw new GraphError(400, "invalid_analysis", "The analysis contains an invalid component.");
    }
    if (componentsById.has(component.id)) {
      throw new GraphError(400, "invalid_analysis", "The analysis contains duplicate component IDs.");
    }
    componentsById.set(component.id, component);
    outgoingById.set(component.id, []);
    incomingById.set(component.id, []);
  }

  const connectionIds = new Set();
  for (const connection of analysis.connections) {
    if (
      !isObject(connection)
      || typeof connection.id !== "string"
      || !connection.id.trim()
      || typeof connection.from !== "string"
      || typeof connection.to !== "string"
      || typeof connection.relationship !== "string"
      || !connection.relationship.trim()
    ) {
      throw new GraphError(400, "invalid_analysis", "The analysis contains an invalid connection.");
    }
    if (connectionIds.has(connection.id)) {
      throw new GraphError(400, "invalid_analysis", "The analysis contains duplicate connection IDs.");
    }
    if (!componentsById.has(connection.from) || !componentsById.has(connection.to)) {
      throw new GraphError(
        400,
        "invalid_analysis",
        `Connection ${connection.id} references an unknown component.`
      );
    }
    connectionIds.add(connection.id);
    outgoingById.get(connection.from).push(connection);
    incomingById.get(connection.to).push(connection);
  }

  return { componentsById, outgoingById, incomingById };
}

function getComponent(graph, componentId) {
  if (typeof componentId !== "string" || !componentId.trim()) {
    throw new GraphError(400, "invalid_component_id", "A non-empty component_id is required.");
  }
  const component = graph.componentsById.get(componentId);
  if (!component) {
    throw new GraphError(404, "component_not_found", "The requested component ID was not found.");
  }
  return component;
}

function connectionSummary(graph, connection, storedDirection) {
  const from = graph.componentsById.get(connection.from);
  const to = graph.componentsById.get(connection.to);
  const warning = reviewWarning("stored relationship", connection);
  return {
    id: connection.id,
    stored_direction: storedDirection,
    from: { id: from.id, name: from.name },
    to: { id: to.id, name: to.name },
    relationship: connection.relationship,
    direction: connection.direction,
    needs_review: connection.needs_review,
    review_warning: warning,
    text: `From ${from.name} (${from.id}) to ${to.name} (${to.id}): ${connection.relationship}`,
  };
}

function lookupComponent(graph, componentId) {
  const component = getComponent(graph, componentId);
  const summary = componentSummary(component);
  return {
    component: summary,
    warnings: summary.review_warning ? [summary.review_warning] : [],
  };
}

function getConnections(graph, componentId) {
  const component = getComponent(graph, componentId);
  const incoming = graph.incomingById
    .get(componentId)
    .map((connection) => connectionSummary(graph, connection, "incoming"));
  const outgoing = graph.outgoingById
    .get(componentId)
    .map((connection) => connectionSummary(graph, connection, "outgoing"));
  const warnings = [
    componentSummary(component).review_warning,
    ...incoming.map((connection) => connection.review_warning),
    ...outgoing.map((connection) => connection.review_warning),
  ].filter(Boolean);

  return {
    component: componentSummary(component),
    incoming,
    outgoing,
    message: incoming.length === 0 && outgoing.length === 0
      ? "No incoming or outgoing stored connections are available for this component."
      : `Found ${incoming.length} incoming and ${outgoing.length} outgoing stored connection(s).`,
    warnings,
  };
}

function tracePath(graph, startComponentId, endComponentId) {
  const start = getComponent(graph, startComponentId);
  const end = getComponent(graph, endComponentId);
  const startSummary = componentSummary(start);
  const endSummary = componentSummary(end);

  if (startComponentId === endComponentId) {
    return {
      found: true,
      start_component: startSummary,
      end_component: endSummary,
      components: [startSummary],
      steps: [],
      message: "Start and destination are the same component.",
      warnings: startSummary.review_warning ? [startSummary.review_warning] : [],
    };
  }

  const queue = [startComponentId];
  const visited = new Set([startComponentId]);
  const previous = new Map();

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const currentId = queue[cursor];
    for (const connection of graph.outgoingById.get(currentId)) {
      const nextId = connection.to;
      if (visited.has(nextId)) {
        continue;
      }
      visited.add(nextId);
      previous.set(nextId, { componentId: currentId, connection });
      if (nextId === endComponentId) {
        queue.length = 0;
        break;
      }
      queue.push(nextId);
    }
  }

  if (!visited.has(endComponentId)) {
    return {
      found: false,
      start_component: startSummary,
      end_component: endSummary,
      components: [],
      steps: [],
      message: NO_PATH_MESSAGE,
      warnings: [
        startSummary.review_warning,
        endSummary.review_warning,
      ].filter(Boolean),
    };
  }

  const reversedSteps = [];
  let currentId = endComponentId;
  while (currentId !== startComponentId) {
    const link = previous.get(currentId);
    reversedSteps.push(link);
    currentId = link.componentId;
  }
  const links = reversedSteps.reverse();
  const components = [
    componentSummary(start),
    ...links.map((link) => componentSummary(graph.componentsById.get(link.connection.to))),
  ];
  const steps = links.map((link) =>
    connectionSummary(graph, link.connection, "outgoing")
  );
  const warnings = [
    ...components.map((component) => component.review_warning),
    ...steps.map((step) => step.review_warning),
  ].filter(Boolean);

  return {
    found: true,
    start_component: startSummary,
    end_component: endSummary,
    components,
    steps,
    message: `Found a path with ${steps.length} directed stored connection(s).`,
    warnings: [...new Set(warnings)],
  };
}

module.exports = {
  GraphError,
  NO_PATH_MESSAGE,
  createGraph,
  getConnections,
  lookupComponent,
  tracePath,
};
