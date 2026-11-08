import type { INestApplication } from '@nestjs/common';
import type { Auth } from '../auth/auth.js';
import { AUTH_BASE_PATH } from '../auth/auth.js';
import { AUTH } from '../auth/auth.tokens.js';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { PROBLEM_CONTENT_TYPE, problemDetailsSchema } from '@zewarhub/contracts';
import { z } from 'zod';

export const DOCS_PATH = 'v1/docs';

/** Every operation can fail with the shared problem format, so it is documented centrally. */
function addProblemResponses(document: OpenAPIObject): OpenAPIObject {
  document.components ??= {};
  document.components.schemas ??= {};
  document.components.schemas['ProblemDetails'] = z.toJSONSchema(problemDetailsSchema, {
    target: 'openapi-3.0',
  }) as object;

  const problemResponse = {
    description: 'Error, as an RFC 9457 problem document',
    content: {
      [PROBLEM_CONTENT_TYPE]: { schema: { $ref: '#/components/schemas/ProblemDetails' } },
    },
  };
  const methods = ['get', 'put', 'post', 'delete', 'patch'] as const;
  for (const path of Object.values(document.paths)) {
    for (const method of methods) {
      const operation = path[method];
      if (operation) operation.responses['default'] = problemResponse;
    }
  }
  return document;
}

type JsonObject = Record<string, unknown>;

/**
 * Better Auth describes its own endpoints. They are merged in under `/v1/auth`, and their schema
 * names are prefixed so they cannot collide with ours.
 */
async function addAuthEndpoints(document: OpenAPIObject, auth: Auth): Promise<void> {
  const generated = (await auth.api.generateOpenAPISchema()) as unknown as {
    paths?: JsonObject;
    components?: { schemas?: JsonObject };
  };
  const renamed = JSON.parse(
    JSON.stringify(generated).replaceAll('#/components/schemas/', '#/components/schemas/Auth'),
  ) as typeof generated;

  document.components ??= {};
  document.components.schemas ??= {};
  for (const [name, schema] of Object.entries(renamed.components?.schemas ?? {})) {
    document.components.schemas[`Auth${name}`] = schema as object;
  }
  for (const [path, item] of Object.entries(renamed.paths ?? {})) {
    for (const operation of Object.values(item as Record<string, JsonObject>)) {
      operation['tags'] = ['Auth'];
    }
    document.paths[`${AUTH_BASE_PATH}${path}`] = item as OpenAPIObject['paths'][string];
  }
}

export async function buildOpenApiDocument(app: INestApplication): Promise<OpenAPIObject> {
  const config = new DocumentBuilder()
    .setTitle('ZewarHub API')
    .setDescription('Seller and admin API for the ZewarHub marketplace.')
    .setVersion('1.0.0')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  await addAuthEndpoints(document, app.get<Auth>(AUTH));
  return addProblemResponses(document);
}
