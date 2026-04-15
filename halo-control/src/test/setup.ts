import "@testing-library/jest-dom/vitest";

// Silence JSDOM's "Not implemented: HTMLCanvasElement.prototype.getContext" stderr noise.
// The production code already wraps canvas calls in try/catch; this stub makes tests quiet.
HTMLCanvasElement.prototype.getContext = () => null;
