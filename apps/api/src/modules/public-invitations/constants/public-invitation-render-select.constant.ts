import type { Prisma } from '@prisma/client';
import { publicInvitationSelect } from './public-invitation-select.constant';

export const publicInvitationRenderSelect = {
  ...publicInvitationSelect,
  data: true,
  themeVersion: {
    select: {
      ...publicInvitationSelect.themeVersion.select,
      schema: true,
      styles: true,
    },
  },
} satisfies Prisma.ProjectSelect;
