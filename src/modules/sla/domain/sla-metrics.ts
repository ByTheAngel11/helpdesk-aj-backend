interface MetricEvaluation {
  warning: boolean;
  breach: boolean;
}

export function evaluateSlaMetric(
  elapsedMinutes: number,
  targetMinutes: number,
  warningAlreadyRecorded: boolean,
  breachAlreadyRecorded: boolean
): MetricEvaluation {
  if (
    !Number.isFinite(elapsedMinutes) ||
    !Number.isFinite(targetMinutes) ||
    elapsedMinutes < 0 ||
    targetMinutes <= 0
  ) {
    throw new Error('Valores inválidos para evaluar el SLA');
  }

  return {
    warning: !warningAlreadyRecorded && elapsedMinutes >= targetMinutes * 0.8,
    breach: !breachAlreadyRecorded && elapsedMinutes > targetMinutes
  };
}
