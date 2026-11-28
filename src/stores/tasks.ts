import {
  taskPriority,
  type InputTask,
  type Task,
  type TaskItem,
  type TaskQuery,
  type TaskRecord,
} from "@/schemas/task";
import { api } from "@/services/api";
import { sessionInfo } from "@/services/auth";
import { defineStore } from "pinia";
import { computed, ref } from "vue";

export const useTasksStore = defineStore("tasks", () => {
  // States
  const tasks = ref<TaskItem[]>([]);
  const incomingTask = ref<TaskItem[]>([]);
  const noDeadlineTask = ref<TaskItem[]>([]);

  const error = ref<string | null>(null);
  const isLoading = ref(false);
  const isAdding = ref(false);

  // Getters
  const getTasks = computed(() => tasks.value);
  const isEmpty = computed(() => tasks.value.length === 0);

  const getIncomingTasks = computed(() => incomingTask.value);
  const getNoDeadlineTasks = computed(() => noDeadlineTask.value);

  // Actions
  async function fetchTasks(query: TaskQuery) {
    isLoading.value = true;
    error.value = null;

    try {
      let data = await api.task.get(query);

      // Sort by status
      data = data.sort(
        (a, b) => taskPriority[a.status] - taskPriority[b.status],
      );

      // Sort by deadline
      data = data.sort((a, b) => {
        if (!a.deadline && !b.deadline) return 0;
        if (!a.deadline) return 1;
        if (!b.deadline) return -1;

        return new Date(a.deadline).getTime() - new Date(b.deadline).getTime();
      });

      tasks.value = [...data];
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal memuat data dari Solid Pod.";
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchIncomingTasks(): Promise<TaskItem[]> {
    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const items = await api.task.get({
      status: "in_progress",
      deadlineFrom: now,
      deadlineTo: sevenDaysLater,
      limit: 5,
    });
    incomingTask.value = items;
    return items;
  }

  async function fetchNoDeadlineTasks(): Promise<TaskItem[]> {
    const items = await api.task.get({
      status: "in_progress",
      deadlineFrom: null,
      deadlineTo: null,
      limit: 5,
    });
    noDeadlineTask.value = items;
    return items;
  }

  async function refreshSideTasks(): Promise<void> {
    await Promise.all([fetchIncomingTasks(), fetchNoDeadlineTasks()]);
  }

  async function postTask(
    newTask: InputTask,
    parentTaskId?: string,
  ): Promise<TaskRecord> {
    const currentWebId = sessionInfo().webId;
    if (!currentWebId) {
      throw new Error("Sesi Solid tidak aktif.");
    }

    isAdding.value = true;
    error.value = null;

    try {
      const taskToCreate: Task = {
        id: `tsk_${crypto.randomUUID()}`,
        proposerId: currentWebId,
        createdAt: new Date(),
        status: "proposed",
        subtasks: [],
        submissions: [],
        ...newTask,
      };

      const record = await api.task.post(taskToCreate, parentTaskId);

      if (!parentTaskId) {
        await Promise.all([fetchTasks({}), refreshSideTasks()]);
      }

      return record;
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal menyimpan tugas ke Solid Pod.";
      throw err;
    } finally {
      isAdding.value = false;
    }
  }

  async function editTask(id: string, editedTask: InputTask) {
    error.value = null;
    try {
      await api.task.patch(id, editedTask);
      await Promise.all([fetchTasks({}), refreshSideTasks()]);
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal memperbarui tugas di Solid Pod.";
      throw err;
    }
  }

  async function delegateTask(id: string, executorWebId: string) {
    error.value = null;
    try {
      const updated = await api.task.delegate(id, executorWebId);
      await Promise.all([fetchTasks({}), refreshSideTasks()]);
      return updated;
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal mendelegasikan tugas di Solid Pod.";
      throw err;
    }
  }

  async function publishTask(id: string, colleagueWebIds: string[]) {
    error.value = null;
    try {
      const updated = await api.task.publish(id, colleagueWebIds);
      await Promise.all([fetchTasks({}), refreshSideTasks()]);
      return updated;
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal mempublikasikan tugas di Solid Pod.";
      throw err;
    }
  }

  async function cancelTask(id: string) {
    error.value = null;
    try {
      const updated = await api.task.cancel(id);
      await Promise.all([fetchTasks({}), refreshSideTasks()]);
      return updated;
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal membatalkan tugas di Solid Pod.";
      throw err;
    }
  }

  return {
    getTasks,
    getIncomingTasks,
    getNoDeadlineTasks,
    error,
    isEmpty,
    isLoading,
    isAdding,
    fetchTasks,
    fetchIncomingTasks,
    fetchNoDeadlineTasks,
    refreshSideTasks,
    postTask,
    editTask,
    delegateTask,
    publishTask,
    cancelTask,
  };
});
