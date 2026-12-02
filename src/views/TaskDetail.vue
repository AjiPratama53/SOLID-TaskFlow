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
    title="Detail Tugas"
    subtitle="Bagi menjadi subtugas, delegasikan ke rekan, kumpulkan hasil."
  />

  <div class="flex-1 flex gap-4 w-full">
    <!-- Content -->
    <div class="flex flex-2 flex-col gap-4">
      <!-- Error alert -->
      <v-alert v-if="error" type="warning" density="default" max-height="4em">
        Error: {{ error }}
      </v-alert>

      <Card>
        <!-- Task - error -->
        <ErrorState v-if="error" @retry="loadTask" />

        <!-- Task - Loading -->
        <div v-else-if="isLoading" class="flex flex-col w-full">
          <div class="flex justify-between gap-8 items-start">
            <v-skeleton-loader
              class="bg-transparent m-0 w-1/5"
              type="sentences"
            />
            <v-skeleton-loader
              class="bg-transparent m-0 w-1/5"
              type="heading"
            />
          </div>
          <v-skeleton-loader class="bg-transparent w-1/2" type="heading" />
          <v-skeleton-loader class="bg-transparent w-1/5" type="text" />
          <v-skeleton-loader class="bg-transparent" type="paragraph" />
        </div>

        <!-- Task - empty -->
        <EmptyState
          v-else-if="!task"
          text="Tugas tidak ditemukan"
          has-action
          prepend-icon="mdi-arrow-left"
          button-text="Kembali"
          @proceed="$router.back()"
        />

        <!-- Task - content -->
        <div v-else class="flex flex-col gap-4">
          <!-- Task header -->
          <div class="flex justify-between gap-8 items-start">
            <div class="flex flex-col">
              <h5>
                Diposting oleh
                <strong>{{
                  isOwner ? "Anda" : (proposer?.name ?? task.proposerId)
                }}</strong>
              </h5>
              <h5>
                {{ formatDate(task?.createdAt)
                }}{{
                  task?.editedAt ? `, Diedit ${formatDate(task?.editedAt)}` : ""
                }}
              </h5>
            </div>

            <!-- Task status -->
            <div
              :class="[
                'px-4 py-0.5 rounded-2xl',
                statusClasses.background200,
                statusClasses.text800,
              ]"
            >
              <h4>• {{ statusMessage }}</h4>
            </div>
          </div>
          <!-- Edit field -->
          <InputTask
            v-if="isOwner && isEditing"
            :task
            is-edit
            @close="isEditing = false"
            @created="loadTask"
          />

          <!-- Task field -->
          <div v-else class="flex flex-col gap-4">
            <!-- Title and edit button -->
            <div v class="flex items-center justify-between gap-4">
              <h2>{{ task?.title }}</h2>
              <v-btn
                v-if="
                  isOwner &&
                  (task?.status === 'proposed' ||
                    task?.status === 'in_progress')
                "
                icon="mdi-square-edit-outline"
                variant="text"
                density="compact"
                rounded
                @click="isEditing = !isEditing"
              />
            </div>

            <!-- Deadline -->
            <div class="flex gap-1">
              <v-icon icon="mdi-clock-outline" />
              <p>
                Tenggat: <strong>{{ formatDate(task?.deadline) }}</strong>
              </p>
            </div>

            <!-- Description -->
            <p>{{ task?.description }}</p>

            <!-- Attachments -->
            <AttachmentList :files="task.files" :links="task.links" />
            <!-- <v-btn
               >file
               <InputFileDialog activator="parent" v-model="files" />
             </v-btn>
             <v-btn
               >link
               <InputLinkDialog activator="parent" v-model="links" />
             </v-btn> -->
          </div>

          <!-- Subtasks -->
          <div v-if="isExecutor" class="flex flex-col gap-2">
            <!-- Header -->
            <div class="flex items-end justify-between gap-4">
              <div class="flex items-center gap-1">
                <v-icon icon="mdi-text" class="text-indigo-600" />
                <h3>Daftar Subtugas</h3>
              </div>
              <h5>{{ task.subtasks.length }} Subtugas aktif</h5>
            </div>

            <!-- Subtask container -->
            <div class="flex flex-col items-start gap-2 w-full">
              <!-- New subtask -->
              <v-btn
                v-if="task.status === 'in_progress'"
                elevation="0"
                class="bg-indigo-600 text-indigo-50"
                text="Subtugas baru"
                prepend-icon="mdi-plus"
                @click="isCreateSubtask = !isCreateSubtask"
              />
              <Card v-if="isCreateSubtask">
                <InputTask
                  :parent-task-id="task.id"
                  @close="isCreateSubtask = false"
                  @created="loadTask"
                />
              </Card>

              <!-- Subtask item -->
              <SubtaskItem
                v-for="subtask in task.subtasks"
                :key="subtask.id"
                v-bind="subtask"
                @updated="loadTask"
              />
            </div>
          </div>

          <!-- Actions -->
          <div v-if="isOwner" class="flex flex-col gap-2">
            <!-- Verify -->
            <v-btn
              v-if="
                task.userId &&
                activeSubmission?.status === 'pending_approval' &&
                task?.status === 'pending_approval'
              "
              class="bg-yellow-600 text-yellow-50"
              elevation="0"
              prepend-icon="mdi-check-circle-outline"
              @click="$router.push(`/submissions/${activeSubmission.id}`)"
              >Verifikasi</v-btn
            >

            <!-- Review -->
            <v-btn
              v-if="
                task.userId &&
                activeSubmission?.status === 'accepted' &&
                task?.status === 'completed'
              "
              class="bg-green-600 text-green-50"
              elevation="0"
              prepend-icon="mdi-file-document-check-outline"
              @click="$router.push(`/submissions/${activeSubmission.id}`)"
              >Review</v-btn
            >

            <div v-if="task && isOwner" class="flex gap-2 w-full">
              <!-- Cancel -->
              <v-btn
                v-if="
                  (task.status === 'proposed' ||
                    task.status === 'in_progress') &&
                  task.subtasks.every(
                    (subtask) => subtask.status !== 'pending_approval',
                  )
                "
                id="cancel-task"
                class="flex flex-1 bg-red-200 text-red-800"
                elevation="0"
              >
                Batalkan penugasan
                <CriticalDialog
                  text="Batalkan penugasan?"
                  color="red"
                  @proceed="handleCancelTask"
                />
              </v-btn>
              <!-- <DialogButton text="Batalkan Penugasan" bg-color="red-200" text-color="red-800" elevation="0"/> -->

              <!-- Delegate -->
              <v-btn
                v-if="task && task.status === 'proposed'"
                class="delegate flex flex-1 bg-gray-600 text-gray-50"
                elevation="0"
                prepend-icon="mdi-account-plus-outline"
                >Delegasikan
                <DelegateDialog :task-id="task.id" @updated="loadTask" />
              </v-btn>

              <!-- Altenate -->
              <v-btn
                v-if="task && task.userId && task.status === 'in_progress'"
                class="delegate flex flex-1 bg-indigo-600 text-indigo-50"
                elevation="0"
                prepend-icon="mdi-swap-horizontal"
                >Alihkan
                <DelegateDialog
                  :task-id="task.id"
                  is-alternate
                  :current-executor="users.getUser(task.userId)"
                  @updated="loadTask"
                />
              </v-btn>
            </div>
          </div>
        </div>
      </Card>
    </div>

    <!-- Submission panel -->
    <div class="flex flex-1 flex-col gap-4">
      <SubmissionPanel
        :submissions="task?.submissions ?? []"
        @accept-task="handleAcceptTask"
        @submit="handleSubmitSubmission"
        @retry="loadTask"
        :task-status="task?.status ?? 'proposed'"
        :error
        :is-loading
        :is-executor
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import AttachmentList from "@/components/AttachmentList.vue";
import Card from "@/components/Card.vue";
import CriticalDialog from "@/components/CriticalDialog.vue";
import DelegateDialog from "@/components/DelegateDialog.vue";
import EmptyState from "@/components/EmptyState.vue";
import ErrorState from "@/components/ErrorState.vue";
import Header from "@/components/Header.vue";
import InputFileDialog from "@/components/InputFileDialog.vue";
import InputLinkDialog from "@/components/InputLinkDialog.vue";
import InputTask from "@/components/InputTask.vue";
import SubmissionPanel from "@/components/SubmissionPanel.vue";
import SubtaskItem from "@/components/SubtaskItem.vue";
import type { Submission, SubmissionItem } from "@/schemas/submission";
import { taskStatusColor, taskStatusMessage, type Task } from "@/schemas/task";
import type { User } from "@/schemas/user";
import { api } from "@/services/api";
import { sessionInfo } from "@/services/auth";
import { useSubmissionsStore } from "@/stores/submissions";
import { useTasksStore } from "@/stores/tasks";
import { useUsersStore } from "@/stores/users";
import { formatDate } from "@/utils/formatDateTime";
import { statusColorClasses } from "@/utils/statusColorClasses";
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";

const route = useRoute();
const taskId = computed<string | undefined>(() => {
  const raw: string | string[] | undefined = route.params.id;
  const value: string | undefined = Array.isArray(raw) ? raw[0] : raw;
  return value;
});

const isEditing = ref(false);
const isCreateSubtask = ref(false);

const error = ref<string | null>(null);
const isLoading = ref(false);

const task = ref<Task | null>(null);
const activeSubmission = ref<SubmissionItem | undefined>();

const statusMessage = ref("");
const statusColor = ref<keyof typeof statusColorClasses>(
  taskStatusColor.proposed,
);
const statusClasses = ref(statusColorClasses[statusColor.value]);

const users = useUsersStore();
const tasks = useTasksStore();
const submissions = useSubmissionsStore();

const proposer = ref<User>();
const isOwner = ref(false);
const isExecutor = ref(false);

async function loadTask() {
  if (!taskId.value) {
    task.value = null;
    return;
  }

  isLoading.value = true;
  error.value = null;

  try {
    const loadedTask = await api.task.getById(taskId.value);
    task.value = loadedTask;

    if (!loadedTask) {
      activeSubmission.value = undefined;
      return;
    }

    if (loadedTask.status === "pending_approval") {
      activeSubmission.value = loadedTask.submissions.find(
        (submission) => submission.status === "pending_approval",
      );
    } else if (loadedTask.status === "completed") {
      activeSubmission.value = loadedTask.submissions.find(
        (submission) => submission.status === "accepted",
      );
    } else {
      activeSubmission.value = undefined;
    }

    const currentWebId = sessionInfo().webId;
    proposer.value = users.getUser(loadedTask.proposerId);
    isOwner.value = currentWebId === loadedTask.proposerId;
    isExecutor.value = currentWebId === loadedTask.userId;

    statusMessage.value = taskStatusMessage[loadedTask.status || "proposed"];
    statusColor.value = taskStatusColor[loadedTask.status || "proposed"];
    statusClasses.value = statusColorClasses[statusColor.value];
  } catch (err) {
    error.value =
      err instanceof Error ? err.message : "Gagal memuat data dari Solid Pod.";
  } finally {
    isLoading.value = false;
  }
}

async function handleSubmitSubmission(payload: {
  files: File[];
  links: URL[];
}) {
  if (!task.value) return;

  const currentWebId = sessionInfo().webId;
  const submitterId = task.value.userId ?? currentWebId;
  if (!submitterId) {
    error.value = "Sesi Solid tidak aktif.";
    return;
  }

  error.value = null;
  isLoading.value = true;

  try {
    const newSubmission: Submission = {
      id: `sbm_${crypto.randomUUID()}`,
      submitterId,
      taskDeadline: task.value.deadline,
      date: new Date(),
      status: "pending_approval",
      files: payload.files,
      links: payload.links,
    };

    await submissions.postSubmission(task.value.id, newSubmission);
    await loadTask();
  } catch (err) {
    error.value =
      err instanceof Error
        ? err.message
        : "Gagal menyimpan pengumpulan ke Solid Pod.";
    isLoading.value = false;
  }
}

async function handleAcceptTask() {
  if (!task.value) return;
  const currentWebId = sessionInfo().webId;
  if (!currentWebId) {
    error.value = "Sesi Solid tidak aktif.";
    return;
  }

  error.value = null;
  isLoading.value = true;

  try {
    await tasks.delegateTask(task.value.id, currentWebId);
    await loadTask();
  } catch (err) {
    error.value =
      err instanceof Error
        ? err.message
        : "Gagal menerima penugasan di Solid Pod.";
    isLoading.value = false;
  }
}

async function handleCancelTask() {
  if (!task.value) return;

  error.value = null;
  isLoading.value = true;

  try {
    await tasks.cancelTask(task.value.id);
    await task.value.subtasks.forEach(async (subtask) => {
      await api.task.cancel(subtask.id);
    });
    await loadTask();
  } catch (err) {
    error.value =
      err instanceof Error
        ? err.message
        : "Gagal membatalkan tugas di Solid Pod.";
    isLoading.value = false;
  }
}

watch(taskId, () => {
  void loadTask();
});

onMounted(() => loadTask());
</script>
