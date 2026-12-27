// Counts native jobs (exports, captions, downloads) that an app restart would throw away.
let activeJobs = 0;

export const hasActiveLongJobs = (): boolean => activeJobs > 0;

export async function trackLongJob<T>(job: Promise<T>): Promise<T> {
  activeJobs += 1;
  try {
    return await job;
  } finally {
    activeJobs -= 1;
  }
}
