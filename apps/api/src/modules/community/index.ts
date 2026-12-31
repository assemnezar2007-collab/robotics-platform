export {
  COMMUNITY_MESSAGE_MODEL_NAME,
  communityMessageSchema,
  getCommunityMessageModel,
  type CommunityAttachmentRecord,
  type CommunityMessageDocument,
  type CommunityMessageRecord,
} from './community-message.model.js';
export {
  CommunityService,
  type CommunityServiceDeps,
} from './community.service.js';
export {
  createCourseCommunityRouter,
  type CommunityRouterDeps,
} from './community.routes.js';
