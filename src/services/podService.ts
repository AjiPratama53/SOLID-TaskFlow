import {
  addUrl,
  createSolidDataset,
  createThing,
  getDatetime,
  getFile,
  getSolidDataset,
  getStringNoLocale,
  getThing,
  getThingAll,
  getUrl,
  getUrlAll,
  overwriteFile,
  removeAll,
  saveSolidDatasetAt,
  setDatetime,
  setStringNoLocale,
  setThing,
  universalAccess,
  type SolidDataset,
  type Thing,
} from "@inrupt/solid-client";
import { RDF_TYPE, VOCAB } from "@/schemas/vocab";
import { getAuthedFetch, sessionInfo } from "./auth";
import type {
  Submission,
  SubmissionItem,
  SubmissionRecord,
  SubmissionStatus,
} from "@/schemas/submission";
import {
  taskPriority,
  type InputTask,
  type Task,
  type TaskItem,
  type TaskQuery,
  type TaskRecord,
  type TaskStatus,
} from "@/schemas/task";

interface PodPaths {
  baseUrl: string;
  indexUrl: string;
  filesContainerUrl: string;
  taskUrl: (taskId: string) => string;
  submissionUrl: (submissionId: string) => string;
}

const VALID_TASK_STATUSES: ReadonlySet<string> = new Set([
  "proposed",
  "in_progress",
  "pending_approval",
  "completed",
  "cancelled",
]);

const VALID_SUBMISSION_STATUSES: ReadonlySet<string> = new Set([
  "pending_approval",
  "accepted",
  "rejected",
]);

function isNotFoundError(error: unknown): boolean {
  const statusCode = (error as { statusCode?: number; status?: number })
    ?.statusCode ?? (error as { status?: number })?.status;
  return statusCode === 404 || String(error).includes("404");
}

function asTaskStatus(value: string | null): TaskStatus {
  return value && VALID_TASK_STATUSES.has(value)
    ? (value as TaskStatus)
    : "proposed";
}

function asSubmissionStatus(value: string | null): SubmissionStatus {
  return value && VALID_SUBMISSION_STATUSES.has(value)
    ? (value as SubmissionStatus)
    : "pending_approval";
}

function parseUrlSafe(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

const PIM_STORAGE = "http://www.w3.org/ns/pim/space#storage";
const RDFS_SEE_ALSO = "http://www.w3.org/2000/01/rdf-schema#seeAlso";
const FOAF_PRIMARY_TOPIC_OF = "http://xmlns.com/foaf/0.1/isPrimaryTopicOf";
const podPathsCache = new Map<string, PodPaths>();
const podPathsInFlight = new Map<string, Promise<PodPaths>>();

async function resolvePodPaths(): Promise<{ webId: string; paths: PodPaths }> {
  const session = sessionInfo();
  if (!session.isLoggedIn || !session.webId) {
    throw new Error("Sesi Solid tidak aktif.");
  }

  const webId = session.webId;
  const cached = podPathsCache.get(webId);
  if (cached) {
    return { webId, paths: cached };
  }

  let pending = podPathsInFlight.get(webId);
  if (!pending) {
    pending = (async () => {
      const authFetch = getAuthedFetch();
      const profileDataset = await getSolidDataset(webId, {
        fetch: authFetch,
      });
      const profileThing = getThing(profileDataset, webId);
      let podRoot = profileThing
        ? getUrlAll(profileThing, PIM_STORAGE)[0]
        : undefined;

      if (!podRoot && profileThing) {
        const altUrls = [
          ...getUrlAll(profileThing, RDFS_SEE_ALSO),
          ...getUrlAll(profileThing, FOAF_PRIMARY_TOPIC_OF),
        ];

        for (const altUrl of altUrls) {
          const altDataset = await getDatasetOrNull(altUrl, authFetch);
          const altThing = altDataset ? getThing(altDataset, webId) : null;
          const altPod = altThing
            ? getUrlAll(altThing, PIM_STORAGE)[0]
            : undefined;
          if (altPod) {
            podRoot = altPod;
            break;
          }
        }
      }

      if (!podRoot) {
        throw new Error("URL penyimpanan Solid Pod tidak ditemukan pada WebID.");
      }

      const baseUrl = `${podRoot.replace(/\/$/, "")}/taskflow/`;
      const paths: PodPaths = {
        baseUrl,
        indexUrl: `${baseUrl}tasks/index.ttl`,
        filesContainerUrl: `${baseUrl}files/`,
        taskUrl: (taskId: string) =>
          `${baseUrl}tasks/${encodeURIComponent(taskId)}.ttl`,
        submissionUrl: (submissionId: string) =>
          `${baseUrl}submissions/${encodeURIComponent(submissionId)}.ttl`,
      };

      podPathsCache.set(webId, paths);
      return paths;
    })().finally(() => {
      podPathsInFlight.delete(webId);
    });

    podPathsInFlight.set(webId, pending);
  }

  return {
    webId,
    paths: await pending,
  };
}

async function getOrCreateDataset(
  url: string,
  authFetch: typeof fetch,
): Promise<SolidDataset> {
  try {
    return await getSolidDataset(url, { fetch: authFetch });
  } catch (error) {
    if (isNotFoundError(error)) {
      return createSolidDataset();
    }
    throw error;
  }
}

async function getDatasetOrNull(
  url: string,
  authFetch: typeof fetch,
): Promise<SolidDataset | null> {
  try {
    return await getSolidDataset(url, { fetch: authFetch });
  } catch (error) {
    if (isNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

export async function uploadFilesToPod(
  filesContainerUrl: string,
  files: File[],
): Promise<string[]> {
  if (files.length === 0) return [];
  const authFetch = getAuthedFetch();
  const baseContainer = filesContainerUrl.endsWith("/")
    ? filesContainerUrl
    : `${filesContainerUrl}/`;

  const uploadedUrls: string[] = [];

  for (const file of files) {
    const safeName = `${crypto.randomUUID()}-${encodeURIComponent(file.name)}`;
    const targetUrl = `${baseContainer}${safeName}`;
    await overwriteFile(targetUrl, file, {
      contentType: file.type || "application/octet-stream",
      fetch: authFetch,
    });
    uploadedUrls.push(targetUrl);
  }

  return uploadedUrls;
}

async function downloadFilesFromPod(fileUrls: string[]): Promise<File[]> {
  if (fileUrls.length === 0) return [];
  const authFetch = getAuthedFetch();

  return Promise.all(
    fileUrls.map(async (fileUrl) => {
      const blob = await getFile(fileUrl, { fetch: authFetch });
      const rawName = fileUrl.split("/").pop() ?? "attachment";
      const withoutUuid = rawName.replace(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i,
        "",
      );
      const fileName = decodeURIComponent(withoutUuid) || "attachment";
      return new File([blob], fileName, {
        type: blob.type || "application/octet-stream",
      });
    }),
  );
}

function createPersistedThing(url: string): Thing {
  return createThing({ url });
}

function buildSubmissionThing(
  submission: Submission | SubmissionItem,
  fileUrls: string[],
  baseUrl: string,
  extra?: {
    submitterId?: string;
    taskDeadline?: Date;
    taskId?: string;
    links?: URL[];
  },
): Thing {
  const slug = encodeURIComponent(submission.id || crypto.randomUUID());
  const thingUrl = `${baseUrl}#submission-${slug}`;
  let thing = createPersistedThing(thingUrl);

  const submitterId =
    ("submitterId" in submission ? submission.submitterId : undefined) ??
    extra?.submitterId ??
    "";
  const taskDeadline =
    ("taskDeadline" in submission ? submission.taskDeadline : undefined) ??
    extra?.taskDeadline;
  const links =
    ("links" in submission ? submission.links : undefined) ??
    extra?.links ??
    [];

  thing = addUrl(thing, RDF_TYPE, VOCAB.Submission);
  thing = setStringNoLocale(thing, VOCAB.id, submission.id);
  thing = setStringNoLocale(thing, VOCAB.submitterId, submitterId);
  thing = setDatetime(thing, VOCAB.date, new Date(submission.date));
  thing = setStringNoLocale(thing, VOCAB.status, submission.status);

  if (extra?.taskId) {
    thing = setStringNoLocale(thing, VOCAB.taskId, extra.taskId);
  }

  if (taskDeadline) {
    thing = setDatetime(thing, VOCAB.taskDeadline, new Date(taskDeadline));
  }

  if (submission.comment) {
    thing = setStringNoLocale(thing, VOCAB.comment, submission.comment);
  }

  for (const link of links) {
    thing = addUrl(thing, VOCAB.hasLink, link.toString());
  }

  for (const fileUrl of fileUrls) {
    thing = addUrl(thing, VOCAB.hasFile, fileUrl);
  }

  return thing;
}

function buildSubmissionItemThing(
  submission: SubmissionItem,
  baseUrl: string,
): Thing {
  const slug = encodeURIComponent(submission.id || crypto.randomUUID());
  const thingUrl = `${baseUrl}#submission-${slug}`;
  let thing = createPersistedThing(thingUrl);

  thing = addUrl(thing, RDF_TYPE, VOCAB.Submission);
  thing = setStringNoLocale(thing, VOCAB.id, submission.id);
  thing = setDatetime(thing, VOCAB.date, new Date(submission.date));
  thing = setStringNoLocale(thing, VOCAB.status, submission.status);

  if (submission.comment) {
    thing = setStringNoLocale(thing, VOCAB.comment, submission.comment);
  }

  return thing;
}

function parseSubmissionItemThing(thing: Thing): SubmissionItem | null {
  const id = getStringNoLocale(thing, VOCAB.id);
  const date = getDatetime(thing, VOCAB.date);
  const status = getStringNoLocale(thing, VOCAB.status);

  if (!id || !date || !status) {
    return null;
  }

  return {
    id,
    status: asSubmissionStatus(status),
    date,
    comment: getStringNoLocale(thing, VOCAB.comment) ?? undefined,
  };
}

function parseSubmissionThing(thing: Thing): SubmissionRecord | null {
  const base = parseSubmissionItemThing(thing);
  const submitterId = getStringNoLocale(thing, VOCAB.submitterId) ?? "";

  if (!base) {
    return null;
  }

  return {
    thingUrl: thing.url,
    id: base.id,
    submitterId,
    taskDeadline: getDatetime(thing, VOCAB.taskDeadline) ?? undefined,
    date: base.date,
    status: base.status,
    comment: base.comment,
    links: getUrlAll(thing, VOCAB.hasLink)
      .map(parseUrlSafe)
      .filter((url): url is URL => url !== null),
    fileUrls: getUrlAll(thing, VOCAB.hasFile),
  };
}

function buildTaskItemThing(
  task: TaskItem,
  baseUrl: string,
): { taskThing: Thing; activeSubmissionThing?: Thing } {
  const slug = encodeURIComponent(task.id || crypto.randomUUID());
  const thingUrl = `${baseUrl}#task-${slug}`;
  let taskThing = createPersistedThing(thingUrl);

  taskThing = addUrl(taskThing, RDF_TYPE, VOCAB.Task);
  taskThing = setStringNoLocale(taskThing, VOCAB.id, task.id);
  taskThing = setStringNoLocale(taskThing, VOCAB.proposerId, task.proposerId);
  taskThing = setDatetime(taskThing, VOCAB.createdAt, new Date(task.createdAt));
  taskThing = setStringNoLocale(taskThing, VOCAB.status, task.status);
  taskThing = setStringNoLocale(taskThing, VOCAB.title, task.title);

  if (task.userId) {
    taskThing = setStringNoLocale(taskThing, VOCAB.userId, task.userId);
  }
  if (task.editedAt) {
    taskThing = setDatetime(taskThing, VOCAB.editedAt, new Date(task.editedAt));
  }
  if (task.deadline) {
    taskThing = setDatetime(taskThing, VOCAB.deadline, new Date(task.deadline));
  }

  let activeSubmissionThing: Thing | undefined;
  if (task.activeSubmission) {
    activeSubmissionThing = buildSubmissionItemThing(
      task.activeSubmission,
      baseUrl,
    );
    taskThing = addUrl(
      taskThing,
      VOCAB.activeSubmission,
      activeSubmissionThing.url,
    );
  }

  return { taskThing, activeSubmissionThing };
}

function parseTaskItemThing(
  dataset: SolidDataset,
  thing: Thing,
): TaskItem | null {
  const id = getStringNoLocale(thing, VOCAB.id);
  const proposerId = getStringNoLocale(thing, VOCAB.proposerId);
  const createdAt = getDatetime(thing, VOCAB.createdAt);
  const title = getStringNoLocale(thing, VOCAB.title);

  if (!id || !proposerId || !createdAt || !title) {
    return null;
  }

  const activeSubUrl = getUrl(thing, VOCAB.activeSubmission);
  let activeSubmission: SubmissionItem | undefined;
  if (activeSubUrl) {
    const subThing = getThing(dataset, activeSubUrl);
    if (subThing) {
      activeSubmission = parseSubmissionItemThing(subThing) ?? undefined;
    }
  }

  return {
    id,
    userId: getStringNoLocale(thing, VOCAB.userId) ?? undefined,
    proposerId,
    createdAt,
    editedAt: getDatetime(thing, VOCAB.editedAt) ?? undefined,
    status: asTaskStatus(getStringNoLocale(thing, VOCAB.status)),
    title,
    deadline: getDatetime(thing, VOCAB.deadline) ?? undefined,
    activeSubmission,
  };
}

/**
 * Menyimpan satu node Task (beserta subtasks dan submissions) ke dataset.
 * Jika subtask tidak memiliki userId/deadline sendiri, mewarisi dari parentTask,
 * dan menghubungkan Task.userId -> Submission.submitterId.
 */
async function upsertTaskNode(
  dataset: SolidDataset,
  datasetUrl: string,
  task: Task | TaskItem,
  filesContainerUrl?: string,
  inheritedUserId?: string,
  inheritedDeadline?: Date,
): Promise<{ dataset: SolidDataset; record: TaskRecord }> {
  const effectiveUserId = task.userId ?? inheritedUserId;
  const effectiveDeadline = task.deadline ?? inheritedDeadline;
  const files = "files" in task ? task.files : [];
  const links = "links" in task ? task.links : [];
  const description = "description" in task ? task.description : "";
  const subtasks = "subtasks" in task ? task.subtasks : [];
  const submissions = "submissions" in task ? task.submissions : [];

  const taskFileUrls = filesContainerUrl
    ? await uploadFilesToPod(filesContainerUrl, files)
    : [];

  const taskSlug = encodeURIComponent(task.id || crypto.randomUUID());
  const taskThingUrl = `${datasetUrl}#task-${taskSlug}`;
  let taskThing = createPersistedThing(taskThingUrl);

  taskThing = addUrl(taskThing, RDF_TYPE, VOCAB.Task);
  taskThing = setStringNoLocale(taskThing, VOCAB.id, task.id);
  taskThing = setStringNoLocale(taskThing, VOCAB.proposerId, task.proposerId);
  taskThing = setDatetime(taskThing, VOCAB.createdAt, new Date(task.createdAt));
  taskThing = setStringNoLocale(taskThing, VOCAB.status, task.status);
  taskThing = setStringNoLocale(taskThing, VOCAB.title, task.title);
  taskThing = setStringNoLocale(taskThing, VOCAB.description, description);

  if (effectiveUserId) {
    taskThing = setStringNoLocale(taskThing, VOCAB.userId, effectiveUserId);
  }

  if (task.editedAt) {
    taskThing = setDatetime(taskThing, VOCAB.editedAt, new Date(task.editedAt));
  }

  if (effectiveDeadline) {
    taskThing = setDatetime(
      taskThing,
      VOCAB.deadline,
      new Date(effectiveDeadline),
    );
  }

  for (const link of links) {
    taskThing = addUrl(taskThing, VOCAB.hasLink, link.toString());
  }

  for (const fileUrl of taskFileUrls) {
    taskThing = addUrl(taskThing, VOCAB.hasFile, fileUrl);
  }

  let currentDataset = dataset;
  const subtaskRecords: TaskRecord[] = [];

  for (const subTask of subtasks) {
    const subResult = await upsertTaskNode(
      currentDataset,
      datasetUrl,
      subTask,
      filesContainerUrl,
      effectiveUserId,
      effectiveDeadline,
    );
    currentDataset = subResult.dataset;
    taskThing = addUrl(taskThing, VOCAB.hasSubtask, subResult.record.thingUrl);
    subtaskRecords.push(subResult.record);
  }

  const submissionRecords: SubmissionRecord[] = [];

  for (const rawSub of submissions) {
    const sub = rawSub as SubmissionItem & Partial<Submission>;
    const linkedSubmitterId = sub.submitterId || effectiveUserId || "";
    const linkedTaskDeadline = sub.taskDeadline ?? effectiveDeadline;
    const subFiles = sub.files ?? [];
    const subLinks = sub.links ?? [];

    const normalizedSubmission: Submission = {
      id: sub.id,
      submitterId: linkedSubmitterId,
      taskDeadline: linkedTaskDeadline,
      date: new Date(sub.date),
      status: sub.status,
      comment: sub.comment,
      files: subFiles,
      links: subLinks,
    };

    const subFileUrls = filesContainerUrl
      ? await uploadFilesToPod(filesContainerUrl, normalizedSubmission.files)
      : [];

    const subThing = buildSubmissionThing(
      normalizedSubmission,
      subFileUrls,
      datasetUrl,
      { taskId: task.id },
    );
    currentDataset = setThing(currentDataset, subThing);
    taskThing = addUrl(taskThing, VOCAB.hasSubmission, subThing.url);

    submissionRecords.push({
      thingUrl: subThing.url,
      id: normalizedSubmission.id,
      submitterId: normalizedSubmission.submitterId,
      taskDeadline: normalizedSubmission.taskDeadline,
      date: normalizedSubmission.date,
      status: normalizedSubmission.status,
      comment: normalizedSubmission.comment,
      links: normalizedSubmission.links,
      fileUrls: subFileUrls,
    });
  }

  currentDataset = setThing(currentDataset, taskThing);

  return {
    dataset: currentDataset,
    record: {
      thingUrl: taskThing.url,
      id: task.id,
      userId: effectiveUserId,
      proposerId: task.proposerId,
      createdAt: new Date(task.createdAt),
      editedAt: task.editedAt ? new Date(task.editedAt) : undefined,
      status: task.status,
      title: task.title,
      deadline: effectiveDeadline ? new Date(effectiveDeadline) : undefined,
      description,
      links,
      fileUrls: taskFileUrls,
      subtasks: subtaskRecords,
      submissions: submissionRecords,
    },
  };
}

export async function saveTaskToPod(
  datasetUrl: string,
  task: Task,
  filesContainerUrl?: string,
): Promise<TaskRecord> {
  const authFetch = getAuthedFetch();
  const dataset = await getOrCreateDataset(datasetUrl, authFetch);

  const { dataset: updatedDataset, record } = await upsertTaskNode(
    dataset,
    datasetUrl,
    task,
    filesContainerUrl,
  );

  await saveSolidDatasetAt(datasetUrl, updatedDataset, { fetch: authFetch });
  return record;
}

function parseTaskNode(
  dataset: SolidDataset,
  thingUrl: string,
  visited = new Set<string>(),
): TaskRecord | null {
  if (visited.has(thingUrl)) return null;
  const thing = getThing(dataset, thingUrl);
  if (!thing) return null;

  const nextVisited = new Set(visited);
  nextVisited.add(thingUrl);

  const deadline = getDatetime(thing, VOCAB.deadline) ?? undefined;
  const rawUserId = getStringNoLocale(thing, VOCAB.userId) ?? undefined;

  const submissions: SubmissionRecord[] = [];
  for (const subUrl of getUrlAll(thing, VOCAB.hasSubmission)) {
    const subThing = getThing(dataset, subUrl);
    if (subThing) {
      const parsed = parseSubmissionThing(subThing);
      if (parsed) {
        submissions.push({
          ...parsed,
          submitterId: parsed.submitterId || rawUserId || "",
          taskDeadline: parsed.taskDeadline ?? deadline,
        });
      }
    }
  }

  const subtasks: TaskRecord[] = [];
  for (const subTaskUrl of getUrlAll(thing, VOCAB.hasSubtask)) {
    const parsedSubTask = parseTaskNode(dataset, subTaskUrl, nextVisited);
    if (parsedSubTask) {
      subtasks.push(parsedSubTask);
    }
  }

  const userId = rawUserId ?? submissions[0]?.submitterId ?? undefined;

  return {
    thingUrl: thing.url,
    id: getStringNoLocale(thing, VOCAB.id) ?? "",
    userId,
    proposerId: getStringNoLocale(thing, VOCAB.proposerId) ?? "",
    createdAt: getDatetime(thing, VOCAB.createdAt) ?? new Date(0),
    editedAt: getDatetime(thing, VOCAB.editedAt) ?? undefined,
    status: asTaskStatus(getStringNoLocale(thing, VOCAB.status)),
    title: getStringNoLocale(thing, VOCAB.title) ?? "",
    deadline,
    description: getStringNoLocale(thing, VOCAB.description) ?? "",
    links: getUrlAll(thing, VOCAB.hasLink)
      .map(parseUrlSafe)
      .filter((url): url is URL => url !== null),
    fileUrls: getUrlAll(thing, VOCAB.hasFile),
    subtasks,
    submissions,
  };
}

export async function readTaskTreeFromPod(
  datasetUrl: string,
  rootTaskId: string,
): Promise<TaskRecord | null> {
  const authFetch = getAuthedFetch();
  const dataset = await getSolidDataset(datasetUrl, { fetch: authFetch });
  const rootThingUrl = `${datasetUrl}#task-${encodeURIComponent(rootTaskId)}`;
  return parseTaskNode(dataset, rootThingUrl);
}

async function upsertTaskIndexEntry(
  indexUrl: string,
  task: TaskItem,
  authFetch: typeof fetch,
): Promise<void> {
  let indexDataset = await getOrCreateDataset(indexUrl, authFetch);
  const { taskThing, activeSubmissionThing } = buildTaskItemThing(
    task,
    indexUrl,
  );

  if (activeSubmissionThing) {
    indexDataset = setThing(indexDataset, activeSubmissionThing);
  }
  indexDataset = setThing(indexDataset, taskThing);

  await saveSolidDatasetAt(indexUrl, indexDataset, { fetch: authFetch });
}

function getActiveSubmissionSummary(
  submissions: SubmissionItem[],
  taskStatus?: TaskStatus,
): SubmissionItem | undefined {
  if (taskStatus === "pending_approval") {
    return submissions.find((s) => s.status === "pending_approval");
  }
  if (taskStatus === "completed") {
    return submissions.find((s) => s.status === "accepted");
  }
  return (
    submissions.find((s) => s.status === "pending_approval") ??
    submissions.find((s) => s.status === "accepted") ??
    submissions[submissions.length - 1]
  );
}

/**
 * Create Task (atau Subtask bila parentTaskId disediakan) pada Solid Pod.
 * Menulis dokumen Task lengkap dan memperbarui indeks TaskItem ringan.
 */
export async function createTaskOnPod(
  task: Task,
  parentTaskId?: string,
): Promise<TaskRecord> {
  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();

  let effectiveTask = task;

  if (parentTaskId) {
    const parentUrl = paths.taskUrl(parentTaskId);
    const parentDataset = await getDatasetOrNull(parentUrl, authFetch);
    if (!parentDataset) {
      throw new Error(`Parent task tidak ditemukan: ${parentTaskId}`);
    }

    const parentThingUrl = `${parentUrl}#task-${encodeURIComponent(parentTaskId)}`;
    const parentThing = getThing(parentDataset, parentThingUrl);
    if (!parentThing) {
      throw new Error(`Data parent task tidak valid: ${parentTaskId}`);
    }

    const parentUserId = getStringNoLocale(parentThing, VOCAB.userId) ?? undefined;
    const parentDeadline = getDatetime(parentThing, VOCAB.deadline) ?? undefined;

    effectiveTask = {
      ...task,
      userId: task.userId ?? parentUserId,
      deadline: task.deadline ?? parentDeadline,
    };
  }

  const taskDatasetUrl = paths.taskUrl(effectiveTask.id);
  const record = await saveTaskToPod(
    taskDatasetUrl,
    effectiveTask,
    paths.filesContainerUrl,
  );

  for (const sub of record.submissions) {
    const subDatasetUrl = paths.submissionUrl(sub.id);
    const subDataset = await getOrCreateDataset(subDatasetUrl, authFetch);
    const subThing = buildSubmissionThing(
      {
        id: sub.id,
        submitterId: sub.submitterId,
        taskDeadline: sub.taskDeadline,
        date: sub.date,
        status: sub.status,
        comment: sub.comment,
        files: [],
        links: sub.links,
      },
      sub.fileUrls,
      subDatasetUrl,
      { taskId: record.id },
    );
    await saveSolidDatasetAt(subDatasetUrl, setThing(subDataset, subThing), {
      fetch: authFetch,
    });
  }

  if (parentTaskId) {
    const parentUrl = paths.taskUrl(parentTaskId);
    const parentDataset = await getOrCreateDataset(parentUrl, authFetch);
    const parentThingUrl = `${parentUrl}#task-${encodeURIComponent(parentTaskId)}`;
    const existingParent = getThing(parentDataset, parentThingUrl);

    if (existingParent) {
      const updatedParent = addUrl(
        existingParent,
        VOCAB.hasSubtask,
        record.thingUrl,
      );
      await saveSolidDatasetAt(
        parentUrl,
        setThing(parentDataset, updatedParent),
        { fetch: authFetch },
      );
    }
  } else {
    await upsertTaskIndexEntry(
      paths.indexUrl,
      {
        id: record.id,
        userId: record.userId,
        proposerId: record.proposerId,
        createdAt: record.createdAt,
        editedAt: record.editedAt,
        status: record.status,
        title: record.title,
        deadline: record.deadline,
        activeSubmission: getActiveSubmissionSummary(record.submissions),
      },
      authFetch,
    );
  }

  return record;
}

function compareTaskItems(a: TaskItem, b: TaskItem): number {
  const priorityDiff = taskPriority[a.status] - taskPriority[b.status];
  if (priorityDiff !== 0) return priorityDiff;

  if (!a.deadline && !b.deadline) {
    const createdDiff =
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    if (createdDiff !== 0) return createdDiff;
  } else if (!a.deadline) {
    return 1;
  } else if (!b.deadline) {
    return -1;
  } else {
    const deadlineDiff =
      new Date(a.deadline).getTime() - new Date(b.deadline).getTime();
    if (deadlineDiff !== 0) return deadlineDiff;
  }

  return a.id.localeCompare(b.id);
}

/**
 * Lazy read daftar TaskItem dari indeks Solid Pod (tanpa mengunduh File/subtasks/submissions penuh).
 */
export async function listTaskItemsFromPod(
  filter: TaskQuery = {},
): Promise<TaskItem[]> {
  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();
  const indexDataset = await getDatasetOrNull(paths.indexUrl, authFetch);

  if (!indexDataset) return [];

  const allItems = getThingAll(indexDataset)
    .filter((thing) => getUrlAll(thing, RDF_TYPE).includes(VOCAB.Task))
    .map((thing) => parseTaskItemThing(indexDataset, thing))
    .filter((item): item is TaskItem => item !== null);

  let items = [...allItems];
  const { status, deadlineFrom, deadlineTo, query, limit, cursor } = filter;

  if (status) items = items.filter((task) => task.status === status);
  if (deadlineFrom === null && deadlineTo === null) {
    items = items.filter((task) => !task.deadline);
  }
  if (deadlineFrom) {
    items = items.filter(
      (task) =>
        task.deadline && new Date(task.deadline) >= new Date(deadlineFrom),
    );
  }
  if (deadlineTo) {
    items = items.filter(
      (task) =>
        task.deadline && new Date(task.deadline) <= new Date(deadlineTo),
    );
  }
  if (query) {
    const normalizedQuery = query.toLowerCase();
    items = items.filter((task) =>
      task.title.toLowerCase().includes(normalizedQuery),
    );
  }

  // Sort by deadline then status priority (primary: taskPriority, secondary: deadline/createdAt, tie-breaker: id)
  items.sort(compareTaskItems);

  if (cursor) {
    const cursorIndex = items.findIndex((task) => task.id === cursor);
    if (cursorIndex !== -1) {
      items = items.slice(cursorIndex + 1);
    } else {
      const cursorTask = allItems.find((task) => task.id === cursor);
      items = cursorTask
        ? items.filter((task) => compareTaskItems(task, cursorTask) > 0)
        : [];
    }
  }

  if (limit !== undefined) {
    items = items.slice(0, Math.max(0, limit));
  }

  return items;
}

async function resolveLazySubtaskItem(
  taskDataset: SolidDataset,
  subTaskUrl: string,
  authFetch: typeof fetch,
): Promise<TaskItem | null> {
  let targetDataset: SolidDataset = taskDataset;
  let targetThing = getThing(taskDataset, subTaskUrl);

  if (!targetThing) {
    const [docUrl] = subTaskUrl.split("#");
    if (!docUrl) return null;

    const remoteDataset = await getDatasetOrNull(docUrl, authFetch);
    if (!remoteDataset) return null;

    targetDataset = remoteDataset;
    targetThing = getThing(remoteDataset, subTaskUrl);
  }

  if (!targetThing) return null;

  const parsed = parseTaskItemThing(targetDataset, targetThing);
  if (!parsed) return null;

  if (
    !parsed.activeSubmission &&
    (parsed.status === "pending_approval" || parsed.status === "completed")
  ) {
    const subItems = (
      await Promise.all(
        getUrlAll(targetThing, VOCAB.hasSubmission).map((url) =>
          resolveLazySubmissionItem(targetDataset, url, authFetch),
        ),
      )
    ).filter((item): item is SubmissionItem => item !== null);

    parsed.activeSubmission = getActiveSubmissionSummary(
      subItems,
      parsed.status,
    );
  }

  return parsed;
}

async function resolveLazySubmissionItem(
  taskDataset: SolidDataset,
  subUrl: string,
  authFetch: typeof fetch,
): Promise<SubmissionItem | null> {
  const embedded = getThing(taskDataset, subUrl);
  if (embedded) {
    return parseSubmissionItemThing(embedded);
  }

  const [docUrl] = subUrl.split("#");
  if (!docUrl) return null;

  const remoteDataset = await getDatasetOrNull(docUrl, authFetch);
  if (!remoteDataset) return null;

  const remoteThing = getThing(remoteDataset, subUrl);
  return remoteThing ? parseSubmissionItemThing(remoteThing) : null;
}

/**
 * On-demand hydration Task lengkap (beserta files) untuk TaskDetail,
 * sementara subtasks tetap berupa TaskItem[] dan submissions berupa SubmissionItem[] (lazy).
 */
export async function readTaskFromPod(taskId: string): Promise<Task | null> {
  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();
  const datasetUrl = paths.taskUrl(taskId);
  const dataset = await getDatasetOrNull(datasetUrl, authFetch);

  if (!dataset) return null;

  const thingUrl = `${datasetUrl}#task-${encodeURIComponent(taskId)}`;
  const thing = getThing(dataset, thingUrl);
  if (!thing) return null;

  const base = parseTaskItemThing(dataset, thing);
  if (!base) return null;

  const fileUrls = getUrlAll(thing, VOCAB.hasFile);
  const subtaskUrls = getUrlAll(thing, VOCAB.hasSubtask);
  const submissionUrls = getUrlAll(thing, VOCAB.hasSubmission);

  const [files, rawSubtasks, rawSubmissions] = await Promise.all([
    downloadFilesFromPod(fileUrls),
    Promise.all(
      subtaskUrls.map((url) => resolveLazySubtaskItem(dataset, url, authFetch)),
    ),
    Promise.all(
      submissionUrls.map((url) =>
        resolveLazySubmissionItem(dataset, url, authFetch),
      ),
    ),
  ]);

  return {
    id: base.id,
    userId: base.userId,
    proposerId: base.proposerId,
    createdAt: base.createdAt,
    editedAt: base.editedAt,
    status: base.status,
    title: base.title,
    deadline: base.deadline,
    description: getStringNoLocale(thing, VOCAB.description) ?? "",
    files,
    links: getUrlAll(thing, VOCAB.hasLink)
      .map(parseUrlSafe)
      .filter((url): url is URL => url !== null),
    subtasks: rawSubtasks.filter((item): item is TaskItem => item !== null),
    submissions: rawSubmissions.filter(
      (item): item is SubmissionItem => item !== null,
    ),
  };
}

export async function updateTaskOnPod(
  taskId: string,
  editedTask: InputTask,
): Promise<Task | null> {
  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();
  const datasetUrl = paths.taskUrl(taskId);
  const dataset = await getDatasetOrNull(datasetUrl, authFetch);

  if (!dataset) return null;

  const thingUrl = `${datasetUrl}#task-${encodeURIComponent(taskId)}`;
  let thing = getThing(dataset, thingUrl);
  if (!thing) return null;

  const newFileUrls = await uploadFilesToPod(
    paths.filesContainerUrl,
    editedTask.files,
  );
  const now = new Date();

  thing = setStringNoLocale(thing, VOCAB.title, editedTask.title);
  thing = setStringNoLocale(thing, VOCAB.description, editedTask.description);
  thing = setDatetime(thing, VOCAB.editedAt, now);

  if (editedTask.deadline) {
    thing = setDatetime(thing, VOCAB.deadline, new Date(editedTask.deadline));
  }

  for (const link of editedTask.links) {
    thing = addUrl(thing, VOCAB.hasLink, link.toString());
  }
  for (const fileUrl of newFileUrls) {
    thing = addUrl(thing, VOCAB.hasFile, fileUrl);
  }

  await saveSolidDatasetAt(datasetUrl, setThing(dataset, thing), {
    fetch: authFetch,
  });

  const indexDataset = await getDatasetOrNull(paths.indexUrl, authFetch);
  const indexThingUrl = `${paths.indexUrl}#task-${encodeURIComponent(taskId)}`;
  const existingIndexThing = indexDataset
    ? getThing(indexDataset, indexThingUrl)
    : null;

  if (existingIndexThing) {
    const parsedIndex = parseTaskItemThing(indexDataset!, existingIndexThing);
    if (parsedIndex) {
      await upsertTaskIndexEntry(
        paths.indexUrl,
        {
          ...parsedIndex,
          title: editedTask.title,
          deadline: editedTask.deadline ?? parsedIndex.deadline,
          editedAt: now,
        },
        authFetch,
      );
    }
  }

  return readTaskFromPod(taskId);
}

/**
 * Create Submission pada Solid Pod dan relasikan dengan Task:
 * Submission.submitterId <-> Task.userId & Submission.taskDeadline <-> Task.deadline.
 */
export async function createSubmissionOnPod(
  taskId: string,
  submission: Submission,
): Promise<SubmissionRecord> {
  const authFetch = getAuthedFetch();
  const { webId, paths } = await resolvePodPaths();

  const taskDatasetUrl = paths.taskUrl(taskId);
  const taskDataset = await getDatasetOrNull(taskDatasetUrl, authFetch);
  if (!taskDataset) {
    throw new Error(`Tugas tidak ditemukan di Pod: ${taskId}`);
  }

  const taskThingUrl = `${taskDatasetUrl}#task-${encodeURIComponent(taskId)}`;
  let taskThing = getThing(taskDataset, taskThingUrl);
  if (!taskThing) {
    throw new Error(`Data tugas tidak ditemukan di Pod: ${taskId}`);
  }

  const taskUserId = getStringNoLocale(taskThing, VOCAB.userId) ?? undefined;
  const taskDeadline = getDatetime(taskThing, VOCAB.deadline) ?? undefined;
  const currentTaskStatus = asTaskStatus(
    getStringNoLocale(taskThing, VOCAB.status),
  );

  if (currentTaskStatus !== "in_progress") {
    throw new Error(
      "Tugas hanya dapat dikumpulkan saat berstatus Sedang dikerjakan.",
    );
  }

  const linkedSubmitterId = submission.submitterId || taskUserId || webId;
  const linkedTaskDeadline = submission.taskDeadline ?? taskDeadline;

  const normalizedSubmission: Submission = {
    ...submission,
    status: "pending_approval",
    submitterId: linkedSubmitterId,
    taskDeadline: linkedTaskDeadline,
    date: new Date(submission.date),
  };

  const fileUrls = await uploadFilesToPod(
    paths.filesContainerUrl,
    normalizedSubmission.files,
  );

  const subDatasetUrl = paths.submissionUrl(normalizedSubmission.id);
  const subDataset = await getOrCreateDataset(subDatasetUrl, authFetch);
  const subThing = buildSubmissionThing(
    normalizedSubmission,
    fileUrls,
    subDatasetUrl,
    { taskId },
  );

  await saveSolidDatasetAt(subDatasetUrl, setThing(subDataset, subThing), {
    fetch: authFetch,
  });

  if (!taskUserId && linkedSubmitterId) {
    taskThing = setStringNoLocale(taskThing, VOCAB.userId, linkedSubmitterId);
  }
  taskThing = setStringNoLocale(taskThing, VOCAB.status, "pending_approval");
  taskThing = addUrl(taskThing, VOCAB.hasSubmission, subThing.url);

  await saveSolidDatasetAt(taskDatasetUrl, setThing(taskDataset, taskThing), {
    fetch: authFetch,
  });

  const indexDataset = await getDatasetOrNull(paths.indexUrl, authFetch);
  const indexThingUrl = `${paths.indexUrl}#task-${encodeURIComponent(taskId)}`;
  const indexThing = indexDataset
    ? getThing(indexDataset, indexThingUrl)
    : null;

  if (indexDataset && indexThing) {
    const parsedIndex = parseTaskItemThing(indexDataset, indexThing);
    if (parsedIndex) {
      await upsertTaskIndexEntry(
        paths.indexUrl,
        {
          ...parsedIndex,
          userId: parsedIndex.userId ?? linkedSubmitterId,
          status: "pending_approval",
          activeSubmission: {
            id: normalizedSubmission.id,
            status: normalizedSubmission.status,
            date: normalizedSubmission.date,
            comment: normalizedSubmission.comment,
          },
        },
        authFetch,
      );
    }
  }

  return {
    thingUrl: subThing.url,
    id: normalizedSubmission.id,
    submitterId: normalizedSubmission.submitterId,
    taskDeadline: normalizedSubmission.taskDeadline,
    date: normalizedSubmission.date,
    status: normalizedSubmission.status,
    comment: normalizedSubmission.comment,
    links: normalizedSubmission.links,
    fileUrls,
  };
}

/**
 * On-demand hydration Submission lengkap (beserta files) untuk ValidateSubmission.
 */
export async function readSubmissionFromPod(
  submissionId: string,
): Promise<Submission | null> {
  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();
  const datasetUrl = paths.submissionUrl(submissionId);
  const dataset = await getDatasetOrNull(datasetUrl, authFetch);

  if (!dataset) return null;

  const thingUrl = `${datasetUrl}#submission-${encodeURIComponent(submissionId)}`;
  const thing = getThing(dataset, thingUrl);
  if (!thing) return null;

  const record = parseSubmissionThing(thing);
  if (!record) return null;

  let submitterId = record.submitterId;
  let taskDeadline = record.taskDeadline;

  const linkedTaskId = getStringNoLocale(thing, VOCAB.taskId);
  if (linkedTaskId && (!submitterId || !taskDeadline)) {
    const taskDatasetUrl = paths.taskUrl(linkedTaskId);
    const taskDataset = await getDatasetOrNull(taskDatasetUrl, authFetch);
    const taskThing = taskDataset
      ? getThing(
          taskDataset,
          `${taskDatasetUrl}#task-${encodeURIComponent(linkedTaskId)}`,
        )
      : null;

    if (taskThing) {
      submitterId =
        submitterId || getStringNoLocale(taskThing, VOCAB.userId) || "";
      taskDeadline =
        taskDeadline ?? getDatetime(taskThing, VOCAB.deadline) ?? undefined;
    }
  }

  const files = await downloadFilesFromPod(record.fileUrls);

  return {
    id: record.id,
    submitterId,
    taskDeadline,
    date: record.date,
    status: record.status,
    comment: record.comment,
    files,
    links: record.links,
  };
}

async function syncTaskIndexEntry(
  paths: PodPaths,
  taskId: string,
  authFetch: typeof fetch,
  updater: (existing: TaskItem) => TaskItem,
): Promise<void> {
  const indexDataset = await getDatasetOrNull(paths.indexUrl, authFetch);
  if (!indexDataset) return;

  const indexThingUrl = `${paths.indexUrl}#task-${encodeURIComponent(taskId)}`;
  const indexThing = getThing(indexDataset, indexThingUrl);
  if (!indexThing) return;

  const parsedIndex = parseTaskItemThing(indexDataset, indexThing);
  if (!parsedIndex) return;

  await upsertTaskIndexEntry(paths.indexUrl, updater(parsedIndex), authFetch);
}

async function grantTaskAccessBestEffort(
  resourceUrls: string[],
  agentWebIds: string[],
  authFetch: typeof fetch,
): Promise<void> {
  const uniqueAgents = [...new Set(agentWebIds.filter(Boolean))];
  if (uniqueAgents.length === 0) return;

  await Promise.allSettled(
    resourceUrls.flatMap((resourceUrl) =>
      uniqueAgents.map((agentWebId) =>
        universalAccess.setAgentAccess(
          resourceUrl,
          agentWebId,
          { read: true, write: true },
          { fetch: authFetch },
        ),
      ),
    ),
  );
}

/**
 * Delegasikan / ambil tugas / alihkan pelaksana:
 * proposed --[delegate/ambil tugas]--> in_progress
 * in_progress --[alternate]--> in_progress (userId baru)
 */
export async function delegateTaskOnPod(
  taskId: string,
  executorWebId: string,
): Promise<Task | null> {
  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();
  const datasetUrl = paths.taskUrl(taskId);
  const dataset = await getDatasetOrNull(datasetUrl, authFetch);

  if (!dataset) {
    throw new Error(`Tugas tidak ditemukan di Pod: ${taskId}`);
  }

  const thingUrl = `${datasetUrl}#task-${encodeURIComponent(taskId)}`;
  let thing = getThing(dataset, thingUrl);
  if (!thing) {
    throw new Error(`Data tugas tidak ditemukan di Pod: ${taskId}`);
  }

  const currentStatus = asTaskStatus(getStringNoLocale(thing, VOCAB.status));
  if (currentStatus !== "proposed" && currentStatus !== "in_progress") {
    throw new Error(
      "Tugas hanya dapat didelegasikan atau diambil saat berstatus Ditugaskan atau Sedang dikerjakan.",
    );
  }

  const now = new Date();
  thing = setStringNoLocale(thing, VOCAB.userId, executorWebId);
  thing = setStringNoLocale(thing, VOCAB.status, "in_progress");
  thing = setDatetime(thing, VOCAB.editedAt, now);

  const fileUrls = getUrlAll(thing, VOCAB.hasFile);

  await saveSolidDatasetAt(datasetUrl, setThing(dataset, thing), {
    fetch: authFetch,
  });

  await grantTaskAccessBestEffort(
    [datasetUrl, ...fileUrls],
    [executorWebId],
    authFetch,
  );

  await syncTaskIndexEntry(paths, taskId, authFetch, (existing) => ({
    ...existing,
    userId: executorWebId,
    status: "in_progress",
    editedAt: now,
  }));

  return readTaskFromPod(taskId);
}

/**
 * Publikasikan tugas ke semua rekan agar dapat diambil (status tetap/menjadi proposed tanpa userId).
 */
export async function publishTaskOnPod(
  taskId: string,
  colleagueWebIds: string[],
): Promise<Task | null> {
  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();
  const datasetUrl = paths.taskUrl(taskId);
  const dataset = await getDatasetOrNull(datasetUrl, authFetch);

  if (!dataset) {
    throw new Error(`Tugas tidak ditemukan di Pod: ${taskId}`);
  }

  const thingUrl = `${datasetUrl}#task-${encodeURIComponent(taskId)}`;
  let thing = getThing(dataset, thingUrl);
  if (!thing) {
    throw new Error(`Data tugas tidak ditemukan di Pod: ${taskId}`);
  }

  const currentStatus = asTaskStatus(getStringNoLocale(thing, VOCAB.status));
  if (currentStatus !== "proposed" && currentStatus !== "in_progress") {
    throw new Error(
      "Tugas hanya dapat dipublikasikan saat berstatus Ditugaskan atau Sedang dikerjakan.",
    );
  }

  const now = new Date();
  thing = removeAll(thing, VOCAB.userId);
  thing = setStringNoLocale(thing, VOCAB.status, "proposed");
  thing = setDatetime(thing, VOCAB.editedAt, now);

  const fileUrls = getUrlAll(thing, VOCAB.hasFile);

  await saveSolidDatasetAt(datasetUrl, setThing(dataset, thing), {
    fetch: authFetch,
  });

  await grantTaskAccessBestEffort(
    [datasetUrl, ...fileUrls],
    colleagueWebIds,
    authFetch,
  );

  await syncTaskIndexEntry(paths, taskId, authFetch, (existing) => ({
    ...existing,
    userId: undefined,
    status: "proposed",
    editedAt: now,
  }));

  return readTaskFromPod(taskId);
}

/**
 * Batalkan tugas:
 * proposed / in_progress --[cancel]--> cancelled
 */
export async function cancelTaskOnPod(taskId: string): Promise<Task | null> {
  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();
  const datasetUrl = paths.taskUrl(taskId);
  const dataset = await getDatasetOrNull(datasetUrl, authFetch);

  if (!dataset) {
    throw new Error(`Tugas tidak ditemukan di Pod: ${taskId}`);
  }

  const thingUrl = `${datasetUrl}#task-${encodeURIComponent(taskId)}`;
  let thing = getThing(dataset, thingUrl);
  if (!thing) {
    throw new Error(`Data tugas tidak ditemukan di Pod: ${taskId}`);
  }

  const currentStatus = asTaskStatus(getStringNoLocale(thing, VOCAB.status));
  if (currentStatus !== "proposed" && currentStatus !== "in_progress") {
    throw new Error(
      "Tugas hanya dapat dibatalkan saat berstatus Ditugaskan atau Sedang dikerjakan.",
    );
  }

  const now = new Date();
  thing = setStringNoLocale(thing, VOCAB.status, "cancelled");
  thing = setDatetime(thing, VOCAB.editedAt, now);

  await saveSolidDatasetAt(datasetUrl, setThing(dataset, thing), {
    fetch: authFetch,
  });

  await syncTaskIndexEntry(paths, taskId, authFetch, (existing) => ({
    ...existing,
    status: "cancelled",
    editedAt: now,
  }));

  return readTaskFromPod(taskId);
}

async function findTaskIdBySubmissionId(
  paths: PodPaths,
  submissionId: string,
  authFetch: typeof fetch,
): Promise<string | undefined> {
  const indexDataset = await getDatasetOrNull(paths.indexUrl, authFetch);
  if (!indexDataset) return undefined;

  const taskItems = getThingAll(indexDataset)
    .filter((thing) => getUrlAll(thing, RDF_TYPE).includes(VOCAB.Task))
    .map((thing) => parseTaskItemThing(indexDataset, thing))
    .filter((item): item is TaskItem => item !== null);

  return taskItems.find(
    (item) => item.activeSubmission?.id === submissionId,
  )?.id;
}

/**
 * Update status Submission (accept / reject) sekaligus transisi status Task terkait:
 * Submission: pending_approval --[accept]--> accepted | pending_approval --[reject]--> rejected
 * Task: pending_approval --[accept]--> completed | pending_approval --[reject]--> in_progress
 */
export async function updateSubmissionStatusOnPod(
  submissionId: string,
  nextStatus: "accepted" | "rejected",
  comment?: string,
): Promise<Submission | null> {
  const trimmedComment = comment?.trim();
  if (nextStatus === "rejected" && !trimmedComment) {
    throw new Error("Beri komentar jika pengumpulan ditolak.");
  }

  const authFetch = getAuthedFetch();
  const { paths } = await resolvePodPaths();
  const subDatasetUrl = paths.submissionUrl(submissionId);
  const subDataset = await getDatasetOrNull(subDatasetUrl, authFetch);

  if (!subDataset) {
    throw new Error(`Pengumpulan tidak ditemukan di Pod: ${submissionId}`);
  }

  const subThingUrl = `${subDatasetUrl}#submission-${encodeURIComponent(submissionId)}`;
  let subThing = getThing(subDataset, subThingUrl);
  if (!subThing) {
    throw new Error(`Data pengumpulan tidak ditemukan di Pod: ${submissionId}`);
  }

  const currentSubStatus = asSubmissionStatus(
    getStringNoLocale(subThing, VOCAB.status),
  );
  if (currentSubStatus !== "pending_approval") {
    throw new Error("Pengumpulan ini sudah diverifikasi sebelumnya.");
  }

  subThing = setStringNoLocale(subThing, VOCAB.status, nextStatus);
  if (trimmedComment) {
    subThing = setStringNoLocale(subThing, VOCAB.comment, trimmedComment);
  }

  await saveSolidDatasetAt(subDatasetUrl, setThing(subDataset, subThing), {
    fetch: authFetch,
  });

  const subRecord = parseSubmissionThing(subThing);
  const linkedTaskId =
    getStringNoLocale(subThing, VOCAB.taskId) ??
    (await findTaskIdBySubmissionId(paths, submissionId, authFetch));

  if (linkedTaskId) {
    const taskDatasetUrl = paths.taskUrl(linkedTaskId);
    const taskDataset = await getDatasetOrNull(taskDatasetUrl, authFetch);

    if (taskDataset) {
      const taskThingUrl = `${taskDatasetUrl}#task-${encodeURIComponent(linkedTaskId)}`;
      let taskThing = getThing(taskDataset, taskThingUrl);

      if (taskThing) {
        const nextTaskStatus: TaskStatus =
          nextStatus === "accepted" ? "completed" : "in_progress";
        const now = new Date();

        taskThing = setStringNoLocale(taskThing, VOCAB.status, nextTaskStatus);
        taskThing = setDatetime(taskThing, VOCAB.editedAt, now);

        const existingSubOnTask = getThing(
          taskDataset,
          `${taskDatasetUrl}#submission-${encodeURIComponent(submissionId)}`,
        );
        let updatedTaskDataset = taskDataset;
        if (existingSubOnTask) {
          let updatedEmbedded = setStringNoLocale(
            existingSubOnTask,
            VOCAB.status,
            nextStatus,
          );
          if (trimmedComment) {
            updatedEmbedded = setStringNoLocale(
              updatedEmbedded,
              VOCAB.comment,
              trimmedComment,
            );
          }
          updatedTaskDataset = setThing(updatedTaskDataset, updatedEmbedded);
        }

        updatedTaskDataset = setThing(updatedTaskDataset, taskThing);

        await saveSolidDatasetAt(taskDatasetUrl, updatedTaskDataset, {
          fetch: authFetch,
        });

        await syncTaskIndexEntry(
          paths,
          linkedTaskId,
          authFetch,
          (existing) => ({
            ...existing,
            status: nextTaskStatus,
            editedAt: now,
            activeSubmission:
              nextStatus === "accepted" && subRecord
                ? {
                    id: subRecord.id,
                    status: "accepted",
                    date: subRecord.date,
                    comment: subRecord.comment,
                  }
                : undefined,
          }),
        );
      }
    }
  }

  return readSubmissionFromPod(submissionId);
}
