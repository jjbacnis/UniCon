/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reads explicit lean self/admin projections without hydration defaults, profile writes or document serialization.
 */
import User = require('./users.model');
import { Types } from 'mongoose';
import Institution = require('../institutions/institutions.model');
import { ApplicationError } from '../../shared/errors';
import { requireActiveAccount } from '../../shared/authorization';
import { toAdminUserDTO } from './users.dto';
import { toSelfProfileDTO } from './users.profile.dto';
const adminUserProjection = Object.freeze({
  _id: 1,
  email: 1,
  firstName: 1,
  lastName: 1,
  status: 1,
  admin: 1,
});
const selfUserProjection = Object.freeze({
  ...adminUserProjection,
  institutionId: 1,
  emailVerifiedAt: 1,
  avatarUrl: 1,
  onboardingCompletedAt: 1,
  birthday: 1,
  bio: 1,
  education: 1,
  lifestyle: 1,
  privacy: 1,
});
async function me(actorId: string) {
  const user = await User.findById(actorId, selfUserProjection).maxTimeMS(5000).lean();
  if (!user) throw new ApplicationError('ACCOUNT_UNAVAILABLE');
  requireActiveAccount({
    id: actorId,
    email: typeof user.email === 'string' ? user.email : '',
    status: user.status,
    admin: user.admin,
  });
  if (!(user.institutionId instanceof Types.ObjectId))
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const college = await Institution.findById(user.institutionId, {
    _id: 1,
    name: 1,
    shortName: 1,
    slug: 1,
  })
    .maxTimeMS(5000)
    .lean();
  return toSelfProfileDTO(user, college);
}
async function usersList() {
  const users = await User.find({}, adminUserProjection).maxTimeMS(5000).lean();
  return users.map(toAdminUserDTO);
}
export = { me, usersList, selfUserProjection, adminUserProjection };
