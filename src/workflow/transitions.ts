import type { UserRole } from './phases.js';
import { WorkflowError } from './workflow-error.js';

export interface StatusTransition {
  fromStatusId: string;
  toStatusId: string;
  allowedRoles: readonly UserRole[];
  requiresPhoto: boolean;
  requiresComment: boolean;
}

export interface TransitionRequest {
  fromStatusId: string;
  toStatusId: string;
  role: UserRole;
  hasPhoto: boolean;
  comment?: string;
}

/** Checks a manual status change against the configured transitions; throws WorkflowError if refused. */
export function checkTransition(transitions: readonly StatusTransition[], req: TransitionRequest): StatusTransition {
  const t = transitions.find((x) => x.fromStatusId === req.fromStatusId && x.toStatusId === req.toStatusId);
  if (!t) throw new WorkflowError('This status change is not allowed');
  if (!t.allowedRoles.includes(req.role)) throw new WorkflowError('Your role may not make this status change');
  if (t.requiresPhoto && !req.hasPhoto) throw new WorkflowError('Upload a photo first');
  if (t.requiresComment && !req.comment?.trim()) throw new WorkflowError('A comment is required');
  return t;
}
