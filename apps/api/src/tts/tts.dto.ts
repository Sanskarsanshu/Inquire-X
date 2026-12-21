import { IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { SARVAM_MAX_TEXT_LENGTH } from './tts.constants';

export class SpeakRequestDto {
  @IsString()
  @MinLength(1, { message: 'Text to synthesize cannot be empty.' })
  @MaxLength(SARVAM_MAX_TEXT_LENGTH, {
    message: `Text must be at most ${SARVAM_MAX_TEXT_LENGTH} characters per request.`,
  })
  text: string;

  /**
   * Optional BCP-47 language code (e.g. "en-IN", "hi-IN", "kn-IN") or "auto".
   * When omitted or "auto", the backend detects the dominant language from the text.
   */
  @IsOptional()
  @IsString()
  @MaxLength(16)
  language?: string;

  /** Optional verified Sarvam speaker ID compatible with the configured model. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  speaker?: string;

  /** Optional speaking pace supported by Sarvam Bulbul (0.5 to 2.0, default 1.0). */
  @IsOptional()
  @IsNumber()
  @Min(0.5)
  @Max(2.0)
  pace?: number;
}
