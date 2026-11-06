import type { INestApplication } from '@nestjs/common';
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

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('ZewarHub API')
    .setDescription('Seller and admin API for the ZewarHub marketplace.')
    .setVersion('1.0.0')
    .build();
  return addProblemResponses(SwaggerModule.createDocument(app, config));
}
