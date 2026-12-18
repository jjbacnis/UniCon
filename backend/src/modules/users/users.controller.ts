/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Translates validated self/admin reads through the current DB-derived actor and explicit service DTOs.
 */
import type { RequestHandler } from 'express';
import type usersService = require('./users.service');
import { readCurrentActor } from '../../shared/authorization';
import { readValidatedRequest } from '../../middleware/validate-request';
import { asRequestError } from '../../shared/errors';
function createUsersController(service: typeof usersService) {
  const me: RequestHandler = async (req, res, next) => {
    try {
      readValidatedRequest(res.locals);
      const data = await service.me(readCurrentActor(req.actor).id);
      res.json({ success: true, data });
    } catch (error: unknown) {
      next(asRequestError(error));
    }
  };
  const usersList: RequestHandler = async (req, res, next) => {
    try {
      readValidatedRequest(res.locals);
      readCurrentActor(req.actor);
      res.json({
        success: true,
        message: 'Users List Retrieved Successfully',
        data: await service.usersList(),
      });
    } catch (error: unknown) {
      next(asRequestError(error));
    }
  };
  return { me, usersList };
}
export = createUsersController;
