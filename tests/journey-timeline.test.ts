import assert from "node:assert";
import test from "node:test";
import {
  projectBaptismMilestone,
  type JourneyTimelineMilestone,
} from "../src/lib/journey-timeline";

const life: JourneyTimelineMilestone = {
  id: "life",
  displayName: "Life",
  internalKey: "community_life",
  isActive: true,
  position: 3,
};

const growth: JourneyTimelineMilestone = {
  id: "growth",
  displayName: "Crescimento",
  internalKey: "growth",
  isActive: true,
  position: 4,
};

const baptism: JourneyTimelineMilestone = {
  id: "baptism",
  displayName: "Batismo",
  internalKey: "baptism",
  isActive: true,
  position: 4,
};

test("projects the configured Baptism milestone after Life for a legacy journey", () => {
  const projected = projectBaptismMilestone([life, growth], baptism);

  assert.deepEqual(
    projected.map((milestone) => milestone.internalKey),
    ["community_life", "baptism", "growth"],
  );
  assert.equal(projected[1].displayName, "Batismo");
  assert.equal(projected[1].isProjected, true);
});

test("does not duplicate Baptism when the journey model already has it", () => {
  const projected = projectBaptismMilestone(
    [life, baptism, growth],
    baptism,
  );

  assert.equal(
    projected.filter((milestone) => milestone.internalKey === "baptism")
      .length,
    1,
  );
  assert.equal(projected[1].isProjected, undefined);
});

test("does not project an inactive or unanchored Baptism milestone", () => {
  assert.deepEqual(
    projectBaptismMilestone([life, growth], {
      ...baptism,
      isActive: false,
    }),
    [life, growth],
  );
  assert.deepEqual(
    projectBaptismMilestone([growth], baptism),
    [growth],
  );
});

test("projects Baptism correctly when community_life is the terminal milestone", () => {
  const projected = projectBaptismMilestone([life], baptism);
  assert.equal(projected.length, 2);
  assert.equal(projected[0].internalKey, "community_life");
  assert.equal(projected[1].internalKey, "baptism");
  assert.equal(projected[1].isProjected, true);
});

test("handles empty lists or null baptism milestone defensively", () => {
  assert.deepEqual(projectBaptismMilestone([], baptism), []);
  assert.deepEqual(projectBaptismMilestone([life], null), [life]);
});

