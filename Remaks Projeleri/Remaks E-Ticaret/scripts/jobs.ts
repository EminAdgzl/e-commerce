import { runJobs } from "../src/lib/jobs";

runJobs()
  .then((report) => {
    console.log(report);
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
