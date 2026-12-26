import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  cloudEvaluationResponseSchema,
  courseExtensionCandidatesResponseSchema,
  monthlyGamesResponseSchema,
  tacticalDetectionListResponseSchema,
  tacticalDetectionRunResponseSchema,
  topOpponentsResponseSchema,
  trainingLogResponseSchema,
} from '@chess-trainer/contracts/lab';
import { requireAuth } from '../../auth/request-auth';
import { parseCloudEvaluationFen, lichessCloudEvaluationClient, LichessCloudEvaluationError } from '../analysis/lichess-cloud-evaluation.client';
import { courseExtensionCandidatesQuerySchema } from './course-extension-candidates/course-extension-candidates.schema';
import { getCourseExtensionCandidates } from './course-extension-candidates/course-extension-candidates.service';
import { getMonthlyGames } from './monthly-games/monthly-games.service';
import {
  tacticalDetectionListSchema,
  tacticalDetectionRunSchema,
} from './tactical-detections/tactical-detection.schema';
import {
  getTacticalDetections,
  runTacticalDetection,
} from './tactical-detections/tactical-detection.service';
import { trainingLogQuerySchema } from './training-log/training-log.schema';
import { getTrainingLog } from './training-log/training-log.service';
import { getTopOpponents } from './top-opponents/top-opponents.service';
import { messageResponseSchema, unauthorizedResponseSchema } from '../../routes/legacy-route.schemas';
import { apiErrorResponseSchema, validationErrorResponseSchema } from '../../routes/api-error.schemas';

const topOpponentsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(200).optional() });
const monthlyGamesQuerySchema = z.object({
  excludeBullet: z.preprocess((value) => value === 'true' ? true : value === 'false' ? false : value, z.boolean().default(false)),
});
const labSchema = <T extends Record<string, unknown>>(operationId: string, summary: string, extra: T) => ({ operationId, tags: ['Lab'], summary, ...extra });

const cloudEvaluationQuerySchema = z.object({ fen: z.string().trim().min(1).max(200) });

const labModule: FastifyPluginAsyncZod = async (app) => {
  app.get('/api/lab/cloud-evaluation', {
    schema: labSchema('getLabCloudEvaluation', 'Look up Lichess Cloud Eval for one FEN without persisting it', {
      querystring: cloudEvaluationQuerySchema,
      response: {
        200: cloudEvaluationResponseSchema,
        400: apiErrorResponseSchema,
        401: unauthorizedResponseSchema,
        502: apiErrorResponseSchema,
        503: apiErrorResponseSchema,
      },
    }),
  }, async (request, reply) => {
    const auth = requireAuth(request, reply);
    if (!auth) return;

    try {
      parseCloudEvaluationFen(request.query.fen);
    } catch {
      return reply.code(400).send({ error: 'The supplied FEN is invalid.' });
    }

    try {
      return await lichessCloudEvaluationClient.fetchPosition(request.query.fen);
    } catch (error) {
      if (error instanceof LichessCloudEvaluationError) {
        return reply.code(error.statusCode === 429 ? 503 : 502).send({ error: error.message });
      }
      request.log.error({ err: error }, 'Cloud Eval lookup failed');
      return reply.code(502).send({ error: 'Cloud Eval lookup failed.' });
    }
  });

  app.get('/api/lab/top-opponents', {
    schema: labSchema('getTopOpponents', 'Get the most frequently faced opponents', {
      querystring: topOpponentsQuerySchema,
      response: { 200: topOpponentsResponseSchema, 400: validationErrorResponseSchema, 401: unauthorizedResponseSchema },
    }),
  }, async (request, reply) => {
    const auth = requireAuth(request, reply);
    if (!auth) return;
    return getTopOpponents(auth.userId, request.query.limit);
  });

  app.get('/api/lab/monthly-games', {
    schema: labSchema('getMonthlyGames', 'Get imported-game counts by month', {
      querystring: monthlyGamesQuerySchema,
      response: { 200: monthlyGamesResponseSchema, 400: validationErrorResponseSchema, 401: unauthorizedResponseSchema },
    }),
  }, async (request, reply) => {
    const auth = requireAuth(request, reply);
    if (!auth) return;
    return getMonthlyGames(auth.userId, { excludeBullet: request.query.excludeBullet });
  });

  app.get('/api/lab/course-extension-candidates', {
    schema: labSchema('getCourseExtensionCandidates', 'Find common opponent continuations after course lines end', {
      description: 'Finds terminal course positions after the user move, then groups opponent continuations by distinct indexed games matching the selected filters.',
      querystring: courseExtensionCandidatesQuerySchema,
      response: {
        200: courseExtensionCandidatesResponseSchema,
        400: validationErrorResponseSchema,
        401: unauthorizedResponseSchema,
        404: messageResponseSchema,
      },
    }),
  }, async (request, reply) => {
    const auth = requireAuth(request, reply);
    if (!auth) return;
    const report = await getCourseExtensionCandidates(auth.userId, request.query);
    if (!report) return reply.status(404).send({ message: 'Course not found' });
    return report;
  });

  app.get('/api/lab/training-log', {
    schema: labSchema('getTrainingLog', 'Get the training activity log', {
      querystring: trainingLogQuerySchema,
      response: { 200: trainingLogResponseSchema, 400: validationErrorResponseSchema, 401: unauthorizedResponseSchema },
    }),
  }, async (request, reply) => {
    const auth = requireAuth(request, reply);
    if (!auth) return;
    return getTrainingLog(auth.userId, request.query);
  });

  app.post('/api/lab/tactical-detections/run', {
    schema: labSchema('runTacticalDetection', 'Run tactical detection over imported games', {
      body: tacticalDetectionRunSchema,
      response: { 200: tacticalDetectionRunResponseSchema, 400: validationErrorResponseSchema, 401: unauthorizedResponseSchema },
    }),
  }, async (request, reply) => {
    const auth = requireAuth(request, reply);
    if (!auth) return;
    return runTacticalDetection(auth.userId, request.body);
  });

  app.get('/api/lab/tactical-detections', {
    schema: labSchema('listTacticalDetections', 'List detected tactical opportunities', {
      querystring: tacticalDetectionListSchema,
      response: { 200: tacticalDetectionListResponseSchema, 400: validationErrorResponseSchema, 401: unauthorizedResponseSchema },
    }),
  }, async (request, reply) => {
    const auth = requireAuth(request, reply);
    if (!auth) return;
    return getTacticalDetections(auth.userId, request.query);
  });
};

export default labModule;
