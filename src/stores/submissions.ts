import type {
  Submission,
  SubmissionItem,
  SubmissionRecord,
} from "@/schemas/submission";
import { api } from "@/services/api";
import { defineStore } from "pinia";
import { computed, ref, type Ref } from "vue";

export const useSubmissionsStore = defineStore("submissions", () => {
  // States
  const submissions: Ref<SubmissionItem[]> = ref([]);
  const error = ref<string | null>(null);
  const isLoading = ref(false);
  const isSubmitting = ref(false);

  // Getters
  const getSubmissions = computed(() => submissions.value);
  const isEmpty = computed(() => submissions.value.length === 0);

  // Actions
  async function fetchSubmissions(taskId?: string) {
    isLoading.value = true;
    error.value = null;

    try {
      const data = await api.submission.get({ taskId });
      submissions.value = [...data];
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal memuat data dari Solid Pod.";
    } finally {
      isLoading.value = false;
    }
  }

  async function postSubmission(
    taskId: string,
    submission: Submission,
  ): Promise<SubmissionRecord> {
    isSubmitting.value = true;
    error.value = null;

    try {
      const record = await api.submission.post(taskId, submission);
      await fetchSubmissions(taskId);
      return record;
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal menyimpan pengumpulan ke Solid Pod.";
      throw err;
    } finally {
      isSubmitting.value = false;
    }
  }

  async function acceptSubmission(
    id: string,
    comment?: string,
  ): Promise<Submission | null> {
    isSubmitting.value = true;
    error.value = null;

    try {
      return await api.submission.accept(id, comment);
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal menerima pengumpulan di Solid Pod.";
      throw err;
    } finally {
      isSubmitting.value = false;
    }
  }

  async function rejectSubmission(
    id: string,
    comment: string,
  ): Promise<Submission | null> {
    isSubmitting.value = true;
    error.value = null;

    try {
      return await api.submission.reject(id, comment);
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Gagal menolak pengumpulan di Solid Pod.";
      throw err;
    } finally {
      isSubmitting.value = false;
    }
  }

  return {
    error,
    isLoading,
    isSubmitting,
    isEmpty,
    getSubmissions,
    fetchSubmissions,
    postSubmission,
    acceptSubmission,
    rejectSubmission,
  };
});
