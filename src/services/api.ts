import type { User } from "@/schemas/user";
import type {
  InputTask,
  Task,
  TaskItem,
  TaskQuery,
  TaskRecord,
} from "@/schemas/task";
import type {
  Submission,
  SubmissionItem,
  SubmissionRecord,
} from "@/schemas/submission";
import type { SolidUserProfile } from "@/schemas/session";

import { getAuthedFetch, sessionInfo } from "@/services/auth";
import {
  cancelTaskOnPod,
  createSubmissionOnPod,
  createTaskOnPod,
  delegateTaskOnPod,
  listTaskItemsFromPod,
  publishTaskOnPod,
  readSubmissionFromPod,
  readTaskFromPod,
  updateSubmissionStatusOnPod,
  updateTaskOnPod,
} from "@/services/podService";
import {
  addUrl,
  getSolidDataset,
  getSourceUrl,
  getThing,
  getStringNoLocale,
  saveSolidDatasetAt,
  setThing,
  getUrl,
  getUrlAll,
  type SolidDataset,
} from "@inrupt/solid-client";
import { FOAF, VCARD } from "@inrupt/vocab-common-rdf";

function getProfileDetails(profileDataset: SolidDataset, webId: string) {
  const profileThing = getThing(profileDataset, webId);

  if (!profileThing) {
    throw new Error(`Dokumen profil tidak ditemukan untuk WebID: ${webId}`);
  }

  return {
    profileThing,
    name:
      getStringNoLocale(profileThing, FOAF.name) ??
      getStringNoLocale(profileThing, VCARD.fn) ??
      null,
    avatarUrl:
      getUrl(profileThing, VCARD.hasPhoto) ??
      getUrl(profileThing, FOAF.img) ??
      null,
  };
}

function validateWebId(webId: string) {
  const value = webId.trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Masukkan WebID rekanmu.");
  }

  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password
  ) {
    throw new Error("WebID tidak valid.");
  }

  return { value, normalized: url.toString() };
}

export const api = {
  session: {
    get: async (webId: string): Promise<SolidUserProfile> => {
      const PIM = {
        storage: "http://www.w3.org/ns/pim/space#storage",
      } as const;

      const session = sessionInfo();
      if (!session.isLoggedIn || session.webId !== webId) {
        throw new Error("Sesi Solid aktif tidak cocok dengan WebID pengguna.");
      }

      const authFetch = getAuthedFetch();

      // 1. Ambil dataset dari URL WebID (klien otomatis menangani fragment #me)
      const profileDataset = await getSolidDataset(webId, {
        fetch: authFetch,
      });
      const { profileThing, name, avatarUrl } = getProfileDetails(
        profileDataset,
        webId,
      );

      // Ambil URL root Pod (pim:storage) untuk keperluan CRUD data selanjutnya
      const podUrls = getUrlAll(profileThing, PIM.storage);

      return {
        webId,
        name,
        avatarUrl,
        podUrls,
      };
    },
  },
  user: {
    get: async (
      webId: string,
    ): Promise<{ users: User[]; failedCount: number }> => {
      const session = sessionInfo();
      if (!session.isLoggedIn || session.webId !== webId) {
        throw new Error("Sesi Solid aktif tidak cocok dengan WebID pengguna.");
      }

      const authFetch = getAuthedFetch();

      const profileDataset = await getSolidDataset(webId, {
        fetch: authFetch,
      });
      const { profileThing } = getProfileDetails(profileDataset, webId);
      const friendWebIds = [
        ...new Set(getUrlAll(profileThing, FOAF.knows)),
      ].filter((friendWebId) => friendWebId !== webId);

      const results = await Promise.allSettled(
        friendWebIds.map(async (friendWebId): Promise<User> => {
          const friendDataset = await getSolidDataset(friendWebId, {
            fetch: authFetch,
          });
          const friendProfile = getProfileDetails(friendDataset, friendWebId);

          return {
            id: friendWebId,
            name:
              friendProfile.name ??
              friendWebId.replace("https://", "").split(".")[0],
            ...(friendProfile.avatarUrl
              ? { avatar: friendProfile.avatarUrl }
              : {}),
          };
        }),
      );

      const users: User[] = [];
      let failedCount = 0;

      for (const result of results) {
        if (result.status === "fulfilled") {
          users.push(result.value);
        } else {
          failedCount += 1;
        }
      }

      return { users, failedCount };
    },
    post: async (ownerWebId: string, inputWebId: string): Promise<void> => {
      const session = sessionInfo();
      const owner = validateWebId(ownerWebId);
      const friend = validateWebId(inputWebId);

      if (
        !session.isLoggedIn ||
        !session.webId ||
        validateWebId(session.webId).normalized !== owner.normalized
      ) {
        throw new Error("Sesi Solid aktif tidak cocok dengan WebID pengguna.");
      }

      if (friend.normalized === owner.normalized) {
        throw new Error(
          "WebID Anda sendiri tidak dapat ditambahkan sebagai teman.",
        );
      }

      const authFetch = getAuthedFetch();

      const profileDataset = await getSolidDataset(owner.value, {
        fetch: authFetch,
      });
      const { profileThing } = getProfileDetails(profileDataset, owner.value);

      if (getUrlAll(profileThing, FOAF.knows).includes(friend.value)) return;

      const updatedDataset = setThing(
        profileDataset,
        addUrl(profileThing, FOAF.knows, friend.value),
      );
      const profileDocumentUrl = getSourceUrl(profileDataset);

      if (!profileDocumentUrl) {
        throw new Error("URL dokumen profil Solid tidak ditemukan.");
      }

      await saveSolidDatasetAt(profileDocumentUrl, updatedDataset, {
        fetch: authFetch,
      });
    },
  },

  task: {
    get: async (filter: TaskQuery): Promise<TaskItem[]> => {
      return listTaskItemsFromPod(filter);
    },
    getById: async (id: string): Promise<Task | null> => {
      return readTaskFromPod(id);
    },
    post: async (task: Task, parentTaskId?: string): Promise<TaskRecord> => {
      return createTaskOnPod(task, parentTaskId);
    },
    patch: async (id: string, task: InputTask): Promise<Task | null> => {
      return updateTaskOnPod(id, task);
    },
    delegate: async (
      id: string,
      executorWebId: string,
    ): Promise<Task | null> => {
      return delegateTaskOnPod(id, executorWebId);
    },
    publish: async (
      id: string,
      colleagueWebIds: string[],
    ): Promise<Task | null> => {
      return publishTaskOnPod(id, colleagueWebIds);
    },
    cancel: async (id: string): Promise<Task | null> => {
      return cancelTaskOnPod(id);
    },
  },

  submission: {
    get: async (query: {
      id?: string;
      taskId?: string;
    }): Promise<SubmissionItem[]> => {
      if (query.taskId) {
        const task = await readTaskFromPod(query.taskId);
        if (!task) return [];
        return query.id
          ? task.submissions.filter((sub) => sub.id === query.id)
          : task.submissions;
      }

      if (query.id) {
        const submission = await readSubmissionFromPod(query.id);
        return submission ? [submission] : [];
      }

      const items = await listTaskItemsFromPod({});
      return items
        .map((item) => item.activeSubmission)
        .filter((item): item is SubmissionItem => Boolean(item));
    },
    getById: async (id: string): Promise<Submission | null> => {
      return readSubmissionFromPod(id);
    },
    post: async (
      taskId: string,
      submission: Submission,
    ): Promise<SubmissionRecord> => {
      return createSubmissionOnPod(taskId, submission);
    },
    accept: async (
      id: string,
      comment?: string,
    ): Promise<Submission | null> => {
      return updateSubmissionStatusOnPod(id, "accepted", comment);
    },
    reject: async (
      id: string,
      comment: string,
    ): Promise<Submission | null> => {
      return updateSubmissionStatusOnPod(id, "rejected", comment);
    },
  },
};
