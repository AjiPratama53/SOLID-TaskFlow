<template>
  <v-dialog activator="parent" max-width="320" v-slot:default="{ isActive }">
    <v-card>
      <!-- Header -->
      <div class="flex justify-center px-8 py-4">
        <h3>{{ props.isAlternate ? "Alihkan" : "Delegasikan" }}</h3>
      </div>

      <v-alert v-if="error" type="error" density="compact" class="mx-4 mb-2">
        {{ error }}
      </v-alert>

      <!-- User list -->
      <v-btn
        rounded="none"
        elevation="0"
        v-for="user in users.getUsers.filter(
          (user) => user.id !== currentExecutor?.id,
        )"
        :key="user.id"
        :disabled="isSubmitting"
        class="flex justify-start px-4 py-6"
        density="default"
        @click="handleDelegate(user, () => (isActive.value = false))"
      >
        <user-item v-bind="user" />
      </v-btn>

      <!-- Publish button -->
      <v-btn
        rounded="none"
        elevation="0"
        :loading="isSubmitting"
        :disabled="isSubmitting"
        :class="`bg-${props.isAlternate ? 'indigo' : 'gray'}-600 text-${props.isAlternate ? 'indigo' : 'gray'}-50`"
        prepend-icon="mdi-tray-arrow-up"
        @click="handlePublish(() => (isActive.value = false))"
        >Publikasikan</v-btn
      >
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import type { User } from "@/schemas/user.ts";
import UserItem from "./UserItem.vue";
import { useTasksStore } from "@/stores/tasks.ts";
import { useUsersStore } from "@/stores/users.ts";
import { ref } from "vue";

const users = useUsersStore();
const tasks = useTasksStore();

const props = defineProps<{
  taskId: string;
  isAlternate?: boolean;
  currentExecutor?: User;
}>();

const emit = defineEmits<{
  updated: [];
}>();

const isSubmitting = ref(false);
const error = ref<string | null>(null);

async function handleDelegate(user: User, close: () => void) {
  if (isSubmitting.value) return;
  isSubmitting.value = true;
  error.value = null;

  try {
    await tasks.delegateTask(props.taskId, user.id);
    emit("updated");
    close();
  } catch (err) {
    error.value =
      err instanceof Error ? err.message : "Gagal mendelegasikan tugas.";
  } finally {
    isSubmitting.value = false;
  }
}

async function handlePublish(close: () => void) {
  if (isSubmitting.value) return;
  isSubmitting.value = true;
  error.value = null;

  try {
    await tasks.publishTask(
      props.taskId,
      users.getUsers.map((user) => user.id),
    );
    emit("updated");
    close();
  } catch (err) {
    error.value =
      err instanceof Error ? err.message : "Gagal mempublikasikan tugas.";
  } finally {
    isSubmitting.value = false;
  }
}
</script>
