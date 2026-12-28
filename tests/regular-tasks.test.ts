import assert from "node:assert/strict";
import test from "node:test";
import {
  createRegularTaskSchema,
  parseRegularTaskSavedTemplates,
  regularTaskCompletionsForDate,
  regularTaskSavedTemplatesNoteId,
  saveRegularTaskTemplateSchema,
  type RegularTaskCompletion,
} from "../src/lib/regular-tasks";

test("regular task creation accepts multiple independently timed tasks", () => {
  const parsed = createRegularTaskSchema.parse({
    tasks: [
      { title: "First task", dueTime: "10:30", project: "Sales", description: "Call clients" },
      { title: "Second task", dueTime: "11:30", project: "Support", description: "Review tickets" },
    ],
    assigneeIds: ["staff-1"],
    schedule: "DAILY",
    carryForward: false,
  });

  assert.deepEqual(parsed.tasks, [
    { title: "First task", dueTime: "10:30", project: "Sales", description: "Call clients" },
    { title: "Second task", dueTime: "11:30", project: "Support", description: "Review tickets" },
  ]);
});

test("regular task creation keeps supporting the previous single-task payload", () => {
  const parsed = createRegularTaskSchema.parse({
    title: "Legacy task",
    dueTime: "10:30",
    description: "Legacy instructions",
    project: "Legacy project",
    assigneeIds: ["staff-1"],
  });

  assert.deepEqual(parsed.tasks, [{
    title: "Legacy task",
    dueTime: "10:30",
    description: "Legacy instructions",
    project: "Legacy project",
  }]);
});

test("saving an assignment as a template requires a template name", () => {
  const taskPlan = {
    tasks: [{ title: "First task", dueTime: "10:30" }],
    assigneeIds: ["staff-1"],
    saveAsTemplate: true,
  };
  assert.throws(() => createRegularTaskSchema.parse(taskPlan));
  assert.equal(
    createRegularTaskSchema.parse({ ...taskPlan, templateName: "Morning Work" }).templateName,
    "Morning Work",
  );
});

test("saved routine templates validate reusable multi-task plans", () => {
  const parsed = saveRegularTaskTemplateSchema.parse({
    action: "saveTemplate",
    name: "Morning Work",
    tasks: [
      { title: "First task", dueTime: "10:30", project: "Sales", description: "Call clients" },
      { title: "Second task", dueTime: "11:30", project: "Support", description: "Review tickets" },
    ],
    schedule: "MON_FRI",
    carryForward: true,
  });
  assert.equal(parsed.name, "Morning Work");
  assert.deepEqual(parsed.tasks.map(({ title, project, description }) => ({ title, project, description })), [
    { title: "First task", project: "Sales", description: "Call clients" },
    { title: "Second task", project: "Support", description: "Review tickets" },
  ]);
});

test("saved routine templates parse safely from organization storage", () => {
  const templates = parseRegularTaskSavedTemplates(JSON.stringify([
    {
      id: "template-1",
      name: "Morning Work",
      tasks: [{ title: "Call clients", dueTime: "10:30", project: "Sales", description: "Review leads" }],
      schedule: "DAILY",
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      carryForward: false,
      createdById: "manager-1",
      createdAt: "2026-12-28T10:00:00.000Z",
    },
    { id: "broken", name: "Broken", tasks: [], schedule: "DAILY" },
  ]));

  assert.equal(templates.length, 1);
  assert.equal(templates[0].tasks[0].dueTime, "10:30");
  assert.equal(regularTaskSavedTemplatesNoteId("org-1"), "regular-task-saved-templates:org-1");
});

test("regular task completions are selected by work date and retain their staff owner", () => {
  const completion = (routineId: string, workDate: string): RegularTaskCompletion => ({
    routineId,
    workDate,
    status: "COMPLETED",
    title: `Routine ${routineId}`,
    project: "Project A",
    note: "",
    completedAt: `${workDate}T10:00:00.000Z`,
    completedById: "staff-1",
  });

  assert.deepEqual(
    regularTaskCompletionsForDate(
      [
        { ownerId: "staff-1", logs: [completion("r1", "2026-12-28"), completion("r2", "2026-12-27")] },
        { ownerId: "staff-2", logs: [completion("r3", "2026-12-28")] },
      ],
      "2026-12-28",
    ).map(({ routineId, ownerId, title, project }) => ({ routineId, ownerId, title, project })),
    [
      { routineId: "r1", ownerId: "staff-1", title: "Routine r1", project: "Project A" },
      { routineId: "r3", ownerId: "staff-2", title: "Routine r3", project: "Project A" },
    ],
  );
});
