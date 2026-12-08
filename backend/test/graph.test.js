const assert = require("node:assert/strict");
const test = require("node:test");
const {
  GraphError,
  NO_PATH_MESSAGE,
  createGraph,
  getConnections,
  lookupComponent,
  tracePath,
} = require("../graph");

function component(id, name = id) {
  return {
    id,
    name,
    description: `${name} description.`,
    position: { description: "Approximate: center" },
    label_ids: [],
    ai_confidence: null,
    needs_review: true,
  };
}

function connection(id, from, to) {
  return {
    id,
    from,
    to,
    relationship: `${from} is related to ${to}.`,
    direction: `${from}_to_${to}`,
    needs_review: true,
  };
}

function analysis(components, connections) {
  return { schema_version: "1.0", components, connections };
}

const cyclicGraph = createGraph(
  analysis(
    ["a", "b", "c", "d", "e"].map((id) => component(id, id.toUpperCase())),
    [
      connection("ab", "a", "b"),
      connection("ba", "b", "a"),
      connection("bd", "b", "d"),
      connection("ac", "a", "c"),
      connection("ce", "c", "e"),
      connection("ed", "e", "d"),
    ]
  )
);

test("tracePath follows stored direction and returns the shortest directed path", () => {
  const result = tracePath(cyclicGraph, "a", "d");

  assert.equal(result.found, true);
  assert.deepEqual(result.components.map(({ id }) => id), ["a", "b", "d"]);
  assert.deepEqual(result.steps.map(({ id }) => id), ["ab", "bd"]);
  assert.deepEqual(result.steps.map(({ stored_direction }) => stored_direction), [
    "outgoing",
    "outgoing",
  ]);
  assert.ok(result.steps.every((step) => step.relationship.includes("is related to")));
  assert.ok(result.steps.every((step) => step.needs_review));
  assert.ok(result.warnings.some((warning) => warning.includes("not verified")));
});

test("tracePath does not infer a reverse path and returns the exact no-path message", () => {
  const result = tracePath(cyclicGraph, "d", "a");

  assert.equal(result.found, false);
  assert.equal(result.message, NO_PATH_MESSAGE);
  assert.deepEqual(result.steps, []);
});

test("tracePath safely handles cycles and identical start and destination", () => {
  const cycleResult = tracePath(cyclicGraph, "a", "c");
  assert.deepEqual(cycleResult.components.map(({ id }) => id), ["a", "c"]);

  const sameResult = tracePath(cyclicGraph, "b", "b");
  assert.equal(sameResult.found, true);
  assert.deepEqual(sameResult.components.map(({ id }) => id), ["b"]);
  assert.deepEqual(sameResult.steps, []);
  assert.equal(sameResult.message, "Start and destination are the same component.");
});

test("lookup is by component ID even when names are duplicated", () => {
  const duplicateNames = createGraph(
    analysis([component("part_a", "Part"), component("part_b", "Part")], [])
  );

  assert.equal(lookupComponent(duplicateNames, "part_b").component.id, "part_b");
});

test("getConnections reports incoming, outgoing, and review status", () => {
  const result = getConnections(cyclicGraph, "b");

  assert.deepEqual(result.incoming.map(({ id }) => id), ["ab"]);
  assert.deepEqual(result.outgoing.map(({ id }) => id), ["ba", "bd"]);
  assert.ok(result.incoming.every(({ stored_direction }) => stored_direction === "incoming"));
  assert.ok(result.outgoing.every(({ stored_direction }) => stored_direction === "outgoing"));
  assert.ok(result.warnings.some((warning) => warning.includes("not verified")));
});

test("isolated components return empty connection lists and empty graphs reject unknown IDs", () => {
  const emptyGraph = createGraph(analysis([], []));
  const isolatedGraph = createGraph(analysis([component("isolated")], []));
  const connections = getConnections(isolatedGraph, "isolated");

  assert.deepEqual(connections.incoming, []);
  assert.deepEqual(connections.outgoing, []);
  assert.match(connections.message, /No incoming or outgoing stored connections/);
  assert.throws(
    () => getConnections(emptyGraph, "missing"),
    (error) => error instanceof GraphError && error.status === 404
  );
  assert.throws(
    () => tracePath(emptyGraph, "start", "end"),
    (error) => error instanceof GraphError && error.code === "component_not_found"
  );
});

test("graph creation rejects invalid references and duplicate component IDs", () => {
  assert.throws(
    () => createGraph(analysis([component("a")], [connection("ab", "a", "b")])),
    (error) => error instanceof GraphError && error.code === "invalid_analysis"
  );
  assert.throws(
    () => createGraph(analysis([component("a"), component("a")], [])),
    (error) => error instanceof GraphError && error.code === "invalid_analysis"
  );
});

test("component lookup rejects malformed and unknown IDs", () => {
  assert.throws(
    () => lookupComponent(cyclicGraph, ""),
    (error) => error instanceof GraphError && error.code === "invalid_component_id"
  );
  assert.throws(
    () => lookupComponent(cyclicGraph, "missing"),
    (error) => error instanceof GraphError && error.status === 404
  );
});
