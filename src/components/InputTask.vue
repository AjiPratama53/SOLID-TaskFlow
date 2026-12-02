<template>
  <!-- InputTask field -->
  <div class="flex flex-col gap-4 w-full items-start">
    <!-- Inputs -->
    <div class="flex flex-col gap-2 w-full">
      <v-text-field
        density="compact"
        autofocus
        hide-details="auto"
        class="w-full"
        clearable
        placeholder="Judul"
        variant="outlined"
        v-model="title"
      />
      <v-textarea
        density="compact"
        hide-details="auto"
        class="w-full"
        clearable
        placeholder="Deskripsi"
        variant="outlined"
        v-model="description"
      />
      <div class="flex gap-2 items-center">
        <p>Tenggat:</p>
        <DateTimePicker v-model="deadline" />
      </div>
    </div>

    <!-- Attachments -->
    <AttachmentList v-model:files="files" v-model:links="links" removable />

    <v-alert v-if="error" type="error" density="compact" class="w-full">
      {{ error }}
    </v-alert>

    <!-- Actions -->
    <div class="flex w-full items-end justify-between gap-8">
      <div class="flex gap-1">
        <v-icon-btn
          id="file-upload"
          rounded="none"
          elevation="0"
          variant="text"
          icon="mdi-tray-arrow-up"
        />
        <v-icon-btn
          id="link-upload"
          rounded="none"
          elevation="0"
          variant="text"
          icon="mdi-link"
        />
      </div>
      <div class="flex gap-1">
        <v-btn
          :disabled="isSubmitting"
          @click="$emit('close')"
          elevation="0"
          variant="text"
          >Batal</v-btn
        >
        <v-btn
          :loading="isSubmitting"
          :disabled="isSubmitting"
          @click="handlePost"
          elevation="0"
          class="bg-indigo-600 text-indigo-50"
          >{{ isEdit ? "Edit" : "Buat" }}</v-btn
        >
      </div>
    </div>
  </div>

  <!-- Upload dialogs -->
  <InputFileDialog activator="#file-upload" v-model="files" />
  <InputLinkDialog activator="#link-upload" v-model="links" />
</template>

<script setup lang="ts">
import DateTimePicker from "./DateTimePicker.vue";
import InputLinkDialog from "./InputLinkDialog.vue";
import { useTasksStore } from "@/stores/tasks.ts";
import { onMounted, onUnmounted, ref } from "vue";
import InputFileDialog from "./InputFileDialog.vue";
import AttachmentList from "./AttachmentList.vue";
import type { InputTask, Task } from "@/schemas/task.ts";

const props = defineProps<{
  isEdit?: boolean;
  taskId?: string;
  parentTaskId?: string;
  task?: Task;
}>();

const emit = defineEmits<{
  close: [];
  created: [];
}>();

// Input task data
const title = ref<string>("");
const description = ref<string>("");
const deadline = ref<string>("");
const files = ref<File[]>([]);
const links = ref<URL[]>([]);
const error = ref<string | null>(null);
const isSubmitting = ref(false);

const tasks = useTasksStore();

async function handlePost() {
  if (isSubmitting.value) return;
  error.value = null;

  if (!title.value.trim() || !description.value.trim()) {
    error.value = "Judul dan deskripsi tugas wajib diisi.";
    return;
  }

  const parsedDeadline =
    deadline.value !== "" ? new Date(deadline.value) : undefined;
  if (parsedDeadline && parsedDeadline <= new Date()) {
    error.value = "Tenggat waktu sudah lewat.";
    return;
  }

  const newTask: InputTask = {
    title: title.value.trim(),
    description: description.value.trim(),
    deadline: parsedDeadline,
    files: files.value,
    links: links.value,
  };

  isSubmitting.value = true;
  try {
    if (props.task && props.isEdit) {
      await tasks.editTask(props.task.id, newTask);
    } else {
      await tasks.postTask(newTask, props.parentTaskId ?? props.taskId);
    }
    emit("created");
    emit("close");
  } catch (err) {
    error.value =
      err instanceof Error
        ? err.message
        : "Gagal menyimpan tugas ke Solid Pod.";
  } finally {
    isSubmitting.value = false;
  }
}

onMounted(() => {
  if (!props.isEdit || !props.task) return;

  title.value = props.task.title;
  description.value = props.task.description;
  deadline.value = props.task.deadline?.toISOString().slice(0, 16) ?? "";
  files.value = [...props.task.files];
  links.value = [...props.task.links];
});

onUnmounted(() => {
  title.value = "";
  description.value = "";
  deadline.value = "";
  files.value = [];
  links.value = [];
});
</script>
