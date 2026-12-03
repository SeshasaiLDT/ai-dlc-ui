import { configure } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

// Slower CI runners need longer than the 1s default to render a screen.
configure({ asyncUtilTimeout: 5000 });
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});

// jsdom does not implement modal dialogs. Real behaviour is checked in the browser tests.
HTMLDialogElement.prototype.showModal = function showModal() {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close = function close() {
  this.removeAttribute('open');
};
