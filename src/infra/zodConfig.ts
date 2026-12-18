import { z } from "zod";

/**
 * Zod would test once whether it may build code at run time (new Function), to check objects
 * faster. The web app's Content-Security-Policy forbids that, and the browser then reports a
 * blocked script. The app's data is small, so the plain checks are enough.
 */
z.config({ jitless: true });
