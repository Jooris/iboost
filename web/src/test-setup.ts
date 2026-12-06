import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// The app's default language for tests: Dutch, as most users.
Object.defineProperty(navigator, 'language', { value: 'nl-BE', configurable: true });
afterEach(cleanup);
