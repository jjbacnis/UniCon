/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Supplies explicitly synthetic P5 native fixtures; never a production provisioning adapter or legacy schema workaround.
 */
const { Types } = require('mongoose');
function syntheticOtpUser(draft) {
  return {
    _id: new Types.ObjectId(draft.userId),
    email: draft.email,
    institutionId: new Types.ObjectId(draft.institutionId),
    emailVerifiedAt: new Date(draft.emailVerifiedAt),
    status: draft.status,
    admin: draft.admin,
    onboardingCompletedAt: draft.onboardingCompletedAt,
    sessionMutationVersion: draft.sessionMutationVersion,
  };
}
function syntheticOtpProvisioner(connection) {
  return async (draft, session) => {
    await connection.db.collection('users').insertOne(syntheticOtpUser(draft), { session });
  };
}
module.exports = { syntheticOtpUser, syntheticOtpProvisioner };
