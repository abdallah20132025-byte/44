'use strict';

class AppError extends Error {
  constructor(key, params = {}) {
    super(key);
    this.name = 'AppError';
    this.key = key;
    this.params = params;
  }
}

class ValidationError extends AppError {
  constructor(key, params = {}) {
    super(key, params);
    this.name = 'ValidationError';
  }
}

module.exports = { AppError, ValidationError };
