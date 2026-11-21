/**
 * Central permission service. All access decisions go through here — routes
 * never compare role names directly. The backend is authoritative.
 */

export const PERMISSIONS = {
  'org.settings': 'Change organisation settings',
  'members.manage': 'Invite, deactivate and change roles of members',
  'roles.manage': 'Create and edit custom roles',
  'teams.manage': 'Create teams and manage team membership',
  'audit.view': 'View the organisation activity log',
  'usage.view': 'View usage information',
  'data.view': 'View organisation case datasets and documents',
  'data.upload': 'Upload case datasets and documents',
  'data.manage': 'Archive datasets and documents',
  'investigation.create': 'Start new investigations',
  'investigation.view_all': 'See every investigation in the organisation',
  'investigation.edit': 'Edit and run investigations they work on',
  'investigation.assign': 'Assign people to investigations and change priority',
  'investigation.archive': 'Archive investigations',
  'review.perform': 'Review findings, annotate and request changes',
  'report.approve': 'Approve investigation briefs (sign-off)',
  'report.export': 'Download reports',
  'comment.create': 'Comment on investigations',
  'watch.manage': 'Set questions to be re-checked automatically',
};

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS);

export const SYSTEM_ROLES = [
  {
    key: 'org_admin', level: 1, name: 'Organisation admin', scope: 'organisation',
    description: 'Manages members, roles, settings, data and organisation-wide access.',
    permissions: ALL_PERMISSIONS.filter((p) => p !== 'report.approve'),
  },
  {
    key: 'pv_lead', level: 2, name: 'Safety lead', scope: 'organisation',
    description: 'Assigns investigations, monitors work, reviews and approves findings.',
    permissions: ['teams.manage', 'audit.view', 'usage.view', 'data.view', 'data.upload', 'data.manage',
      'investigation.create', 'investigation.view_all', 'investigation.edit', 'investigation.assign',
      'investigation.archive', 'review.perform', 'report.approve', 'report.export', 'comment.create', 'watch.manage'],
  },
  {
    key: 'investigator', level: 3, name: 'Investigator', scope: 'assigned',
    description: 'Creates investigations, analyses evidence, prepares briefs and submits them for review.',
    permissions: ['data.view', 'data.upload', 'investigation.create', 'investigation.edit', 'report.export',
      'comment.create', 'watch.manage'],
  },
  {
    key: 'medical_reviewer', level: 4, name: 'Medical reviewer', scope: 'assigned',
    description: 'Reviews investigations, annotates briefs and approves findings when assigned.',
    permissions: ['data.view', 'review.perform', 'report.approve', 'report.export', 'comment.create'],
  },
  {
    key: 'auditor', level: 5, name: 'Auditor', scope: 'organisation',
    description: 'Read-only oversight of investigations, review history and the activity log.',
    permissions: ['investigation.view_all', 'audit.view', 'data.view'],
  },
  {
    key: 'viewer', level: 6, name: 'Viewer', scope: 'assigned',
    description: 'Read-only access to investigations shared with them.',
    permissions: [],
  },
];

/** Investigation-level roles a person can hold on one investigation. */
export const INVESTIGATION_ROLES = ['owner', 'investigator', 'reviewer', 'collaborator', 'viewer'];

export function has(ctx, permission) {
  if (!ctx?.membership) return false;
  return ctx.permissions.has(permission);
}

/**
 * ctx = { user, orgId, membership, permissions:Set, teamIds:Set }
 * inv = investigation row; invRole = this user's role on the investigation (or null)
 */
export function invAccess(ctx, inv, invRole) {
  const sameOrg = inv && ctx?.orgId && inv.org_id === ctx.orgId && !!ctx.membership;
  if (!sameOrg) return none();
  const viewAll = has(ctx, 'investigation.view_all');
  const assign = has(ctx, 'investigation.assign');
  const teamVisible = inv.visibility === 'team' && inv.team_id && ctx.teamIds?.has(inv.team_id);
  const orgVisible = inv.visibility === 'organisation';
  const canView = viewAll || !!invRole || teamVisible || orgVisible;
  const archived = inv.status === 'archived';
  const editorRole = invRole === 'owner' || invRole === 'investigator';
  const canEdit = !archived && has(ctx, 'investigation.edit') && (editorRole || assign);
  const canReview = !archived && has(ctx, 'review.perform') && (invRole === 'reviewer' || assign);
  // Segregation of duties: the person who owns the work cannot sign it off.
  const canApprove = canReview && has(ctx, 'report.approve') && inv.owner_id !== ctx.user.id;
  return {
    canView,
    canEdit,
    canRun: canEdit,
    canAssign: !archived && assign,
    canReview,
    canApprove,
    canComment: canView && !archived && has(ctx, 'comment.create'),
    canExport: canView && has(ctx, 'report.export'),
    canArchive: has(ctx, 'investigation.archive') && (invRole === 'owner' || assign),
    canWatch: canEdit && has(ctx, 'watch.manage'),
    invRole: invRole || null,
  };
}

function none() {
  return {
    canView: false, canEdit: false, canRun: false, canAssign: false, canReview: false,
    canApprove: false, canComment: false, canExport: false, canArchive: false, canWatch: false, invRole: null,
  };
}

/** SQL fragment restricting investigations to what the user may see. Params appended to `params`. */
export function visibleInvestigationsSql(ctx, params, alias = 'i') {
  params.push(ctx.orgId);
  const orgIdx = params.length;
  if (has(ctx, 'investigation.view_all')) return `${alias}.org_id = $${orgIdx}`;
  params.push(ctx.user.id);
  const userIdx = params.length;
  const teamIds = [...(ctx.teamIds || [])];
  params.push(JSON.stringify(teamIds));
  const teamIdx = params.length;
  return `${alias}.org_id = $${orgIdx} AND (
    ${alias}.visibility = 'organisation'
    OR EXISTS (SELECT 1 FROM investigation_members m WHERE m.investigation_id = ${alias}.id AND m.user_id = $${userIdx})
    OR (${alias}.visibility = 'team' AND ${alias}.team_id IS NOT NULL AND $${teamIdx}::jsonb ? ${alias}.team_id::text)
  )`;
}
