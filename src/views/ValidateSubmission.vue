<template>
  <!-- Back button -->
  <v-btn
    class="text-indigo-600"
    variant="text"
    density="compact"
    elevation="0"
    prepend-icon="mdi-arrow-left"
    text="Kembali"
    @click="$router.back()"
  />

  <!-- Header -->
  <Header
    title="Verifikasi Pengumpulan"
    subtitle="Evaluasi hasil kerja kiriman rekan Anda."
  />

  <div class="flex gap-4 flex-1 w-full">
    <!-- Content -->
    <div class="flex flex-2 flex-col gap-4">
      <v-alert v-if="error" type="warning" density="default" max-height="4em">
        Error: {{ error }}
      </v-alert>

      <Card>
        <!-- Submission - error -->
        <ErrorState v-if="error" @retry="loadSubmission" />

        <!-- Submission - loading -->
        <div v-else-if="isLoading" class="flex flex-col w-full">
          <div class="flex justify-between gap-8 items-start">
            <v-skeleton-loader class="bg-transparent m-0 w-1/5" type="text" />
            <v-skeleton-loader
              class="bg-transparent m-0 w-1/5"
              type="heading"
            />
          </div>
          <v-skeleton-loader class="bg-transparent w-1/2" type="text" />
          <v-skeleton-loader class="bg-transparent w-1/5" type="sentences" />
        </div>

        <!-- Submission - empty -->
        <EmptyState
          v-else-if="!submission"
          text="Pengumpulan tidak ditemukan"
          has-action
          prepend-icon="mdi-arrow-left"
          button-text="Kembali"
          @proceed="$router.back"
        />

        <!-- Submission - content -->
        <div v-else class="flex flex-col gap-4">
          <!-- Header -->
          <div class="flex justify-between gap-8 items-start">
            <h5>
              Dikirim oleh
              <strong>{{
                isSubmitter
                  ? "Anda"
                  : (users.getUser(submission.submitterId)?.name ??
                    submission.submitterId)
              }}</strong>
            </h5>

            <!-- status -->
            <h4
              :class="[
                'px-4 py-0.5 rounded-2xl',
                statusClasses.background200,
                statusClasses.text800,
              ]"
            >
              • {{ statusMessage }}
            </h4>
          </div>

          <!-- Title -->
          <!-- <h2>{{ submission. }}</h2> -->

          <!-- Deadline -->
          <div class="flex gap-1">
            <v-icon icon="mdi-clock-outline" />
            <span class="flex gap-1 items-center">
              <p>
                Waktu Pengumpulan:
                <strong>{{ isLate ? "Terlambat" : "Tepat waktu" }}</strong>
              </p>
              <h5>(Diserahkan pada {{ formatDateTime(submission?.date) }})</h5>
            </span>
          </div>

          <!-- Description -->
          <!-- <p>
             Lorem ipsum dolor sit amet, consectetuer adipiscing elit. Aenean
             commodo ligula eget dolor. Aenean massa. Cum sociis natoque penatibus
             et.
           </p> -->

          <!-- Attachments -->
          <div class="flex flex-col gap-2">
            <!-- Header -->
            <div class="flex items-center justify-between gap-8">
              <div class="flex flex-col">
                <div class="flex items-center gap-1">
                  <v-icon icon="mdi-text" class="text-indigo-600" />
                  <h3>Daftar Lampiran</h3>
                </div>
                <h5>
                  {{ submission.files.length + submission.links.length }}
                  lampiran
                </h5>
              </div>
              <!-- <v-btn
                 class="text-indigo-600"
                 prepend-icon="mdi-check-underline"
                 text="Unduh semua (.zip)"
                 variant="text"
               /> -->
            </div>

            <!-- Attachment list -->
            <AttachmentList
              v-if="submission.files.length > 0 || submission.links.length > 0"
              :files="submission.files"
              :links="submission.links"
              downloadable
            />
            <!-- <v-btn
              >Link
              <InputLinkDialog activator="parent" v-model="links" />
            </v-btn>
            <v-btn
              >File
              <InputFileDialog activator="parent" v-model="files" />
            </v-btn> -->
          </div>
        </div>
      </Card>
    </div>

    <!-- Side panel -->
    <div class="flex flex-1 flex-col gap-4">
      <Card>
        <!-- Verification card - Loading -->
        <v-skeleton-loader v-if="isLoading">
          <v-skeleton-loader type="paragraph"> </v-skeleton-loader>
          <v-skeleton-loader type="image"> </v-skeleton-loader>
          <v-skeleton-loader type="actions"> </v-skeleton-loader>
        </v-skeleton-loader>

        <!-- Verification card - content -->
        <div v-else-if="submission" class="flex flex-col gap-4">
          <!-- Header -->
          <div class="flex flex-col">
            <div class="flex gap-1 items-center">
              <v-icon icon="mdi-message-draw" class="text-indigo-600" />
              <h3>Keputusan Verifikasi</h3>
            </div>
            <p>
              Periksa kelengkapan lampiran dan terima/tolak pengumpulan ini
              secara teliti.
            </p>
          </div>

          <template v-if="submission.status === 'pending_approval'">
            <!-- Comments -->
            <div class="flex flex-col gap-2">
              <h4>Komentar</h4>
              <v-textarea
                density="compact"
                hide-details="auto"
                class="w-full"
                :clearable="submission.status === 'pending_approval'"
                :readonly="submission.status !== 'pending_approval'"
                placeholder="Tulis catatan review atau instruksi revisi"
                variant="outlined"
                v-model="comment"
              />
              <v-alert v-if="isInvalid" type="error">
                Beri komentar jika pengumpulan ditolak
              </v-alert>
            </div>

            <!-- Actions -->
            <div class="flex gap-2">
              <!-- Accept -->
              <v-btn
                id="accept-submission"
                prepend-icon="mdi-check-circle-outline"
                class="flex-1 bg-green-600 text-green-50"
                elevation="0"
                :loading="isUpdating"
                :disabled="isUpdating"
                >Terima</v-btn
              >
              <CriticalDialog
                activator="#accept-submission"
                text="Terima pengumpulan?"
                @proceed="handleAccept"
                color="green"
                inverse-action
              />

              <!-- Reject submission -->
              <v-btn
                prepend-icon="mdi-close-circle-outline"
                class="flex-1 bg-red-600 text-red-50"
                elevation="0"
                :loading="isUpdating"
                :disabled="isUpdating"
                >Tolak
                <CriticalDialog
                  text="Tolak pengumpulan?"
                  @proceed="handleReject"
                  color="red"
                />
              </v-btn>
            </div>
          </template>
        </div>
      </Card>
    </div>
  </div>
</template>

<script setup lang="ts">
import AttachmentList from "@/components/AttachmentList.vue";
import Card from "@/components/Card.vue";
import CriticalDialog from "@/components/CriticalDialog.vue";
import EmptyState from "@/components/EmptyState.vue";
import ErrorState from "@/components/ErrorState.vue";
import Header from "@/components/Header.vue";
import InputFileDialog from "@/components/InputFileDialog.vue";
import InputLinkDialog from "@/components/InputLinkDialog.vue";
import {
  submissionStatusColor,
  submissionStatusMessage,
  type Submission,
} from "@/schemas/submission";
import { api } from "@/services/api";
import { sessionInfo } from "@/services/auth";
import { useSubmissionsStore } from "@/stores/submissions";
import { useUsersStore } from "@/stores/users";
import { formatDateTime } from "@/utils/formatDateTime";
import { statusColorClasses } from "@/utils/statusColorClasses";
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";

const route = useRoute();
const submissionId = computed<string | undefined>(() => {
  const raw: string | string[] | undefined = route.params.id;
  const value: string | undefined = Array.isArray(raw) ? raw[0] : raw;
  return value;
});

const submission = ref<Submission | null>(null);
const error = ref<string | null>(null);
const isInvalid = ref(false);
const isLoading = ref(false);
const isUpdating = ref(false);

const comment = ref("");

const users = useUsersStore();
const submissionsStore = useSubmissionsStore();
const isSubmitter = ref(false);

const statusMessage = ref("");
const statusColor = ref<keyof typeof statusColorClasses>(
  submissionStatusColor.pending_approval,
);
const statusClasses = ref(statusColorClasses[statusColor.value]);

const isLate = computed(
  () =>
    submission.value?.taskDeadline &&
    new Date(submission.value.date) > new Date(submission.value.taskDeadline),
);

async function loadSubmission() {
  if (!submissionId.value) {
    submission.value = null;
    return;
  }

  isLoading.value = true;
  error.value = null;

  try {
    const loadedSubmission = await api.submission.getById(submissionId.value);
    submission.value = loadedSubmission;

    if (!loadedSubmission) return;

    const currentWebId = sessionInfo().webId;
    isSubmitter.value = currentWebId === loadedSubmission.submitterId;

    comment.value = loadedSubmission.comment ?? "";
    statusMessage.value =
      submissionStatusMessage[loadedSubmission.status || "pending_approval"];
    statusColor.value =
      submissionStatusColor[loadedSubmission.status || "pending_approval"];
    statusClasses.value = statusColorClasses[statusColor.value];
  } catch (err) {
    error.value =
      err instanceof Error ? err.message : "Gagal memuat data dari Solid Pod.";
  } finally {
    isLoading.value = false;
  }
}

async function handleAccept() {
  if (!submission.value || isUpdating.value) return;
  isInvalid.value = false;
  error.value = null;
  isUpdating.value = true;

  try {
    await submissionsStore.acceptSubmission(
      submission.value.id,
      comment.value.trim() || undefined,
    );
    await loadSubmission();
  } catch (err) {
    error.value =
      err instanceof Error
        ? err.message
        : "Gagal menerima pengumpulan di Solid Pod.";
  } finally {
    isUpdating.value = false;
  }
}

async function handleReject() {
  if (!submission.value || isUpdating.value) return;
  if (comment.value.trim() === "") {
    isInvalid.value = true;
    return;
  }

  isInvalid.value = false;
  error.value = null;
  isUpdating.value = true;

  try {
    await submissionsStore.rejectSubmission(
      submission.value.id,
      comment.value.trim(),
    );
    await loadSubmission();
  } catch (err) {
    error.value =
      err instanceof Error
        ? err.message
        : "Gagal menolak pengumpulan di Solid Pod.";
  } finally {
    isUpdating.value = false;
  }
}

watch(submissionId, () => {
  void loadSubmission();
});

onMounted(() => loadSubmission());
</script>
