<template>
  <v-card class="flex flex-col w-full gap-2 p-4 bg-indigo-100" elevation="0">
    <!-- header -->
    <div class="flex items-center justify-between gap-8">
      <div class="flex gap-1 items-center">
        <a
          class="self-start cursor-pointer"
          @click="$router.push(`/tasks/${id}`)"
        >
          <h4>{{ title }}</h4>
        </a>
      </div>
      <div
        :class="[
          'px-4 py-0.5 rounded-2xl',
          statusClasses.background200,
          statusClasses.text800,
        ]"
      >
        <h5>• {{ statusMessage }}</h5>
      </div>
    </div>

    <!-- body -->
    <div class="flex items-end justify-between gap-8">
      <!-- deadline -->
      <div class="flex gap-1 items-center">
        <v-icon icon="mdi-clock-outline" size="small" />
        <p>
          Tenggat:
          <strong>{{ deadline ? formatDateTime(deadline) : "--" }}</strong>
        </p>
      </div>

      <!-- detail & action -->
      <div v-if="isOwner" class="flex gap-1 items-center">
        <!-- colleagues -->
        <card
          v-if="userId && !isOwner"
          class="flex bg-white pl-1 pr-4 py-1 rounded-4xl"
          elevation="0"
        >
          <UserItem v-bind="users.getUser(userId) ?? { id: '', name: '' }" />
        </card>

        <!-- Delegate -->
        <v-btn
          v-if="status === 'proposed'"
          prepend-icon="mdi-account-plus-outline"
          class="bg-gray-600 text-gray-50"
          elevation="0"
          rounded
          >Delegasikan
          <DelegateDialog :task-id="props.id" @updated="$emit('updated')" />
        </v-btn>

        <!-- Alternate -->
        <v-btn
          v-if="status === 'in_progress'"
          prepend-icon="mdi-swap-horizontal"
          class="bg-indigo-600 text-indigo-50"
          elevation="0"
          rounded
          >Alihkan
          <DelegateDialog
            :task-id="props.id"
            is-alternate
            :current-executor="userId ? users.getUser(userId) : undefined"
            @updated="$emit('updated')"
          />
        </v-btn>

        <!-- Verify -->
        <v-btn
          v-if="
            props.activeSubmission?.status === 'pending_approval' &&
            status === 'pending_approval'
          "
          prepend-icon="mdi-check-circle-outline"
          class="bg-yellow-600 text-yellow-50"
          elevation="0"
          rounded
          @click="$router.push(`/submissions/${props.activeSubmission.id}`)"
          >Verifikasi
        </v-btn>

        <!-- Review -->
        <v-btn
          v-if="
            props.activeSubmission?.status === 'accepted' &&
            status === 'completed'
          "
          prepend-icon="mdi-file-document-check-outline"
          class="bg-green-600 text-green-50"
          elevation="0"
          rounded
          @click="$router.push(`/submissions/${props.activeSubmission.id}`)"
          >Review
        </v-btn>
      </div>
    </div>
  </v-card>
</template>

<script setup lang="ts">
import {
  taskStatusColor,
  taskStatusMessage,
  type TaskItem,
} from "@/schemas/task";
import { formatDateTime } from "@/utils/formatDateTime";
import { statusColorClasses } from "@/utils/statusColorClasses";
import DelegateDialog from "./DelegateDialog.vue";
import UserItem from "./UserItem.vue";
import { useUsersStore } from "@/stores/users.ts";
import { computed } from "vue";
import { sessionInfo } from "@/services/auth.ts";

const props = defineProps<TaskItem>();
defineEmits<{ updated: [] }>();

const isOwner = computed(() => props.proposerId === sessionInfo().webId);

const statusMessage = computed(() => taskStatusMessage[props.status]);
const statusColor = computed(() => taskStatusColor[props.status]);
const statusClasses = computed(() => statusColorClasses[statusColor.value]);

const users = useUsersStore();
</script>
