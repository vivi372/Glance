import { invokeCommand, type InvokeOptions } from './tauriClient';
import type { SkillDefinition, UpsertSkillInput } from '../types/ipc';

/**
 * 스킬 SSOT CRUD Tauri IPC 호출 래퍼 (`settings` · `ai_overlay` 공용).
 */
export const skillsApi = {
  listSkills(options?: InvokeOptions<SkillDefinition[]>) {
    return invokeCommand<SkillDefinition[]>('list_skills', undefined, options);
  },

  upsertSkill(input: UpsertSkillInput, options?: InvokeOptions<SkillDefinition>) {
    return invokeCommand<SkillDefinition>('upsert_skill', { input }, options);
  },

  deleteSkill(id: string, options?: InvokeOptions<{ deleted: boolean }>) {
    return invokeCommand<{ deleted: boolean }>('delete_skill', { id }, options);
  },
};
