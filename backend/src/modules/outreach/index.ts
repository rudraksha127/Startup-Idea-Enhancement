import { AppModule } from "../../common/module.interface.js";
import { outreachRouter } from "./outreach.routes.js";

export const outreachModule: AppModule = {
  name: "outreach",
  routePrefix: "/outreach",
  router: outreachRouter,
};

export { OutreachService } from "./outreach.service.js";
