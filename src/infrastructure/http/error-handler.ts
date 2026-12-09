import type { ErrorRequestHandler } from 'express';

export const errorHandler: ErrorRequestHandler = (
  error,
  _req,
  res,
  next
) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error.type === 'entity.parse.failed') {
    res.status(400).json({
      error: 'Formato JSON inválido'
    });
    return;
  }

  if (error.type === 'entity.too.large') {
    res.status(413).json({
      error: 'La solicitud supera el tamaño permitido'
    });
    return;
  }

  console.error('Error interno:', error);

  res.status(500).json({
    error: 'Ocurrió un error interno en el servidor'
  });
};