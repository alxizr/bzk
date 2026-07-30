import { ApiProperty } from '@nestjs/swagger';

import type {
  HealthResponse,
  ReadinessResponse,
  RuntimeEnvironment,
} from '@bzk/contracts';

export class HealthResponseDto implements HealthResponse {
  @ApiProperty({ type: String, enum: ['ok'] })
  status!: HealthResponse['status'];

  @ApiProperty({ type: String })
  service!: string;

  @ApiProperty({ type: String })
  version!: string;

  @ApiProperty({ type: String, enum: ['development', 'test', 'production'] })
  environment!: RuntimeEnvironment;

  @ApiProperty({ type: String, example: '2026-07-25T00:00:00.000Z' })
  timestamp!: string;

  @ApiProperty({ type: Number, example: 12345 })
  uptimeMs!: number;
}

export class ReadinessResponseDto implements ReadinessResponse {
  @ApiProperty({ type: String, enum: ['ready', 'degraded'] })
  status!: ReadinessResponse['status'];

  @ApiProperty({ type: String })
  service!: string;

  @ApiProperty({ type: String })
  version!: string;

  @ApiProperty({ type: String, example: '2026-07-25T00:00:00.000Z' })
  timestamp!: string;

  @ApiProperty({ type: String, enum: ['ok'] })
  configuration!: ReadinessResponse['configuration'];

  @ApiProperty({ type: String, enum: ['configured', 'not-configured', 'down'] })
  database!: ReadinessResponse['database'];

  @ApiProperty({ type: String, enum: ['configured', 'not-configured'] })
  openai!: ReadinessResponse['openai'];
}
