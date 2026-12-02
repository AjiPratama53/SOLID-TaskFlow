<template>
  <Card :class="['flex flex-col gap-2 border-l-6', statusClasses.border600]">
    <!-- Task header -->
    <div class="flex justify-between gap-8 items-start">
      <div class="flex flex-col">
        <h5>
          Diposting oleh
          <strong>{{
            isOwner ? "Anda" : (users.getUser(proposerId)?.name ?? proposerId)
          }}</strong>
        </h5>
        <h5>
          {{ formatDate(createdAt)
          }}{{ editedAt ? `, Diedit ${formatDate(editedAt)}` : "" }}
        </h5>
      </div>

      <!-- Task status -->
      <div
        :class="[
          'px-4 py-0.5 rounded-2xl',
          statusClasses.background200,
          statusClasses.text600,
        ]"
      >
        <h4>• {{ statusMessage }}</h4>
      </div>
    </div>

    <!-- Title -->
    <a class="self-start cursor-pointer" @click="$router.push(`/tasks/${id}`)">
      <h2>{{ title }}</h2>
    </a>

    <div class="flex justify-between items-end gap-8">
      <!-- Deadline -->
      <div class="flex gap-1">
        <v-icon icon="mdi-clock-outline" />
        <p>
          Tenggat:
          <strong>{{ deadline ? formatDateTime(deadline) : "--" }}</strong>
        </p>
      </div>

      <!-- Actions -->
      <div v-if="isOwner" class="flex gap-1 items-center">
        <!-- colleagues -->
        <card
          v-if="userId !== sessionInfo().webId && isOwner"
          :class="[
            'flex pl-1 pr-4 py-1 rounded-4xl',
            statusClasses.background200,
          ]"
          elevation="0"
        >
          <UserItem
            v-if="userId"
            v-bind="users.getUser(userId) ?? { id: '', name: '' }"
          />
        </card>

        <!-- Delegate -->
        <v-btn
          v-if="props.status === 'proposed'"
          prepend-icon="mdi-account-plus-outline"
          class="bg-gray-600 text-gray-50"
          elevation="0"
          rounded
          >Delegasikan
          <DelegateDialog :task-id="props.id" />
        </v-btn>

        <!-- Alternate -->
        <v-btn
          v-if="userId && props.status === 'in_progress'"
          prepend-icon="mdi-swap-horizontal"
          class="bg-indigo-600 text-indigo-50"
          elevation="0"
          rounded
          >Alihkan
          <DelegateDialog
            :task-id="props.id"
            is-alternate
            :current-executor="users.getUser(userId)"
          />
        </v-btn>

        <!-- Verify -->
        <v-btn
          v-if="
            userId &&
            activeSubmission?.status === 'pending_approval' &&
            props.status === 'pending_approval'
          "
          prepend-icon="mdi-check-circle-outline"
          class="bg-yellow-600 text-yellow-50"
          elevation="0"
          rounded
          @click="$router.push(`/submissions/${activeSubmission.id}`)"
          >Verifikasi
        </v-btn>

        <!-- Review -->
        <v-btn
          v-if="
            userId &&
            activeSubmission?.status === 'accepted' &&
            props.status === 'completed'
          "
          prepend-icon="mdi-file-document-check-outline"
          class="bg-green-600 text-green-50"
          elevation="0"
          rounded
          @click="$router.push(`/submissions/${activeSubmission.id}`)"
          >Review
        </v-btn>
      </div>
    </div>
  </Card>
</template>

<script setup lang="ts">
import {
  taskStatusColor,
  taskStatusMessage,
  type TaskItem,
} from "@/schemas/task.ts";
import { statusColorClasses } from "@/utils/statusColorClasses";
import Card from "./Card.vue";
import { formatDate, formatDateTime } from "@/utils/formatDateTime.ts";
import UserItem from "./UserItem.vue";
import DelegateDialog from "./DelegateDialog.vue";
import { sessionInfo } from "@/services/auth";
import { useUsersStore } from "@/stores/users.ts";
import { computed } from "vue";

const props = defineProps<TaskItem>();

const users = useUsersStore();

const isOwner = computed(() => props.proposerId === sessionInfo().webId);

const statusMessage = computed(() => taskStatusMessage[props.status]);
const statusColor = computed(() => taskStatusColor[props.status]);
const statusClasses = computed(() => statusColorClasses[statusColor.value]);
</script>
