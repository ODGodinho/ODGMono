import { ConsoleLogger } from "@odg/log";
import { Option, program } from "commander";

import MakeFile, {
    type HttpMethodType,
    type MakeConfigOptions,
    type MakeEventOptions,
    type MakeExceptionOptions,
    type MakeHandlerOptions,
    type MakeListenerOptions,
    type MakePageOptions,
    type MakeSelectorOptions,
    type MakeServiceOptions,
    type RemoveConfigOptions,
} from "./Generators/MakeFile.ts";
import { noRegisterOption, registerOption } from "./Options/register-option.ts";

const make = new MakeFile(new ConsoleLogger());

const pathOption = "-p, --path <path>";

function collect(value: string, previous: string[] = []): string[] {
    return [ ...previous, value ];
}

const commandPathsDefaults = {
    pages: "./src/Pages/",
    selectors: "./src/Selectors/",
    handlers: "./src/Handlers/",
    listeners: "./src/app/Listeners/",
    exceptions: "./src/Exceptions/",
};

const registrationDefaults = {
    containerEnumPath: "./src/app/Enums/ContainerName.ts",
    eventEnumPath: "./src/app/Enums/EventName.ts",
    configEnumPath: "./src/app/Enums/ConfigName.ts",
    containerInterfacePath: "./@types/ContainerInterface.d.ts",
    eventsInterfacePath: "./@types/EventsInterface.d.ts",
    pagesIndexPath: "./src/Pages/index.ts",
    selectorsIndexPath: "./src/Selectors/index.ts",
    handlersIndexPath: "./src/Handlers/index.ts",
    listenersIndexPath: "./src/app/Listeners/index.ts",
    envExamplePath: "./.env.example",
    eventPayloadType: "EventBrowserParameters",
};

program
    .command("make:page")
    .name("make:page")
    .argument("<pageName>", "page name create")
    .option(pathOption, "Destination Page Path", commandPathsDefaults.pages)
    .option("-s, --selectors", "Create Selectors", false)
    .option("--selectorPath <selectorPath>", "Selector Path", commandPathsDefaults.selectors)
    .option(
        "-e, --event <eventBaseName>",
        [
            "Event base name for this page (EventName.<Name>Event + EventsInterface when --register;",
            "idempotent if member exists). When set, --listeners subscribes to this event",
        ].join(" "),
    )
    .option(
        "--listeners",
        "Scaffold <PageName>EventListener (subscribes to --event or, if omitted, <pageName>Event)",
        false,
    )
    .option("--listenersPath <listenersPath>", "Listener TS output folder", commandPathsDefaults.listeners)
    .option("--handlerPath <handlerPath>", "Handler Path", commandPathsDefaults.handlers)
    .option("--handler-from <handlerFrom>", "Use If Handler From")
    .option("--handler-to <handlerTo>", "Use if Handler To")
    .option("--handler", "Create default <PageName>Handler alongside the page", false)
    .addOption(registerOption("Enable post-scaffold registration (Container, barrels, events, etc.)"))
    .addOption(noRegisterOption())
    .option("--containerEnumPath <containerEnumPath>", "Container enum path", registrationDefaults.containerEnumPath)
    .option("--eventEnumPath <eventEnumPath>", "EventName enum path", registrationDefaults.eventEnumPath)
    .option("--configEnumPath <configEnumPath>", "ConfigName enum path", registrationDefaults.configEnumPath)
    .option(
        "--containerInterfacePath <containerInterfacePath>",
        "ContainerInterface path",
        registrationDefaults.containerInterfacePath,
    )
    .option(
        "--eventsInterfacePath <eventsInterfacePath>",
        "EventsInterface path",
        registrationDefaults.eventsInterfacePath,
    )
    .option("--pagesIndexPath <pagesIndexPath>", "Pages barrel path", registrationDefaults.pagesIndexPath)
    .option(
        "--selectorsIndexPath <selectorsIndexPath>",
        "Selectors barrel path",
        registrationDefaults.selectorsIndexPath,
    )
    .option("--handlersIndexPath <handlersIndexPath>", "Handlers barrel path", registrationDefaults.handlersIndexPath)
    .option(
        "--listenersIndexPath <listenersIndexPath>",
        "Listeners barrel path",
        registrationDefaults.listenersIndexPath,
    )
    .option("--envExamplePath <envExamplePath>", ".env.example path", registrationDefaults.envExamplePath)
    .option("--typeImport <statement>", "Explicit import statement to insert (repeatable)", collect, [])
    .option("--eventPayloadType <type>", "EventsInterface payload type", registrationDefaults.eventPayloadType)
    .description("Test command description")
    .version("0.1.1")
    .action(async (pageName: string, options: MakePageOptions) => make.generatePage(pageName, options));

program
    .command("make:selector")
    .name("make:selector")
    .argument("<selectorName>", "selector of page name")
    .option(pathOption, "Destination Selector Path", commandPathsDefaults.selectors)
    .addOption(registerOption("Enable post-scaffold registration (Container, barrels, etc.)"))
    .addOption(noRegisterOption())
    .option(
        "--selectorsIndexPath <selectorsIndexPath>",
        "Selectors barrel path",
        registrationDefaults.selectorsIndexPath,
    )
    .option("--typeImport <statement>", "Explicit import statement to insert (repeatable)", collect, [])
    .description("Test command description")
    .version("0.1.1")
    .action(async (
        selectorName: string,
        options: MakeSelectorOptions,
    ) => make.generateSelectors(selectorName, options));

program
    .command("make:handler")
    .name("make:handler")
    .argument("<handlerName>", "selector of page name")
    .option("--handler-from <handlerFrom>", "handler source page")
    .option("--handler-to <handlerTo>", "handler destination page")
    .option(pathOption, "Destination Path", commandPathsDefaults.handlers)
    .addOption(registerOption("Enable post-scaffold registration"))
    .addOption(noRegisterOption())
    .option(
        "--containerEnumPath <containerEnumPath>",
        "ContainerName enum path",
        registrationDefaults.containerEnumPath,
    )
    .option(
        "--containerInterfacePath <containerInterfacePath>",
        "ContainerInterface path",
        registrationDefaults.containerInterfacePath,
    )
    .option("--handlersIndexPath <handlersIndexPath>", "Handlers barrel path", registrationDefaults.handlersIndexPath)
    .option("--typeImport <statement>", "Explicit import statement to insert (repeatable)", collect, [])
    .description("Make Handler file")
    .version("0.1.1")
    .action(async (handlerName: string, options: MakeHandlerOptions) => make.generateHandler(handlerName, options));

program
    .command("make:event")
    .name("make:event")
    .argument("<eventName>", "Event base name (adds EventName.<Name>Event + EventsInterface entry when --register)")
    .option(pathOption, "EventName enum file path", registrationDefaults.eventEnumPath)
    .addOption(registerOption("Enable post-scaffold registration (enums + EventsInterface)"))
    .addOption(noRegisterOption())
    .option(
        "--containerEnumPath <containerEnumPath>",
        "ContainerName enum path",
        registrationDefaults.containerEnumPath,
    )
    .option(
        "--containerInterfacePath <containerInterfacePath>",
        "ContainerInterface path",
        registrationDefaults.containerInterfacePath,
    )
    .option(
        "--eventsInterfacePath <eventsInterfacePath>",
        "EventsInterface path",
        registrationDefaults.eventsInterfacePath,
    )
    .option("--typeImport <statement>", "Explicit import statement to insert (repeatable)", collect, [])
    .option("--eventPayloadType <type>", "EventsInterface payload type", registrationDefaults.eventPayloadType)
    .description("Register a new event (EventName + EventsInterface). Use make:listener to add a listener class.")
    .version("0.1.1")
    .action(async (eventName: string, options: MakeEventOptions) => {
        await make.generateEvent(eventName, {
            ...options,
            eventEnumPath: options.eventEnumPath ?? options.path,
        });
    });

program
    .command("make:listener")
    .name("make:listener")
    .argument("<listenerName>", "Listener base name (class <Name>EventListener)")
    .requiredOption("--event <event>", "Existing event base name (e.g. Login → EventName.LoginEvent)")
    .option(pathOption, "Destination listener folder", commandPathsDefaults.listeners)
    .addOption(registerOption("Enable post-scaffold registration (Container, barrels, etc.)"))
    .addOption(noRegisterOption())
    .option(
        "--containerEnumPath <containerEnumPath>",
        "ContainerName enum path",
        registrationDefaults.containerEnumPath,
    )
    .option(
        "--containerInterfacePath <containerInterfacePath>",
        "ContainerInterface path",
        registrationDefaults.containerInterfacePath,
    )
    .option(
        "--listenersIndexPath <listenersIndexPath>",
        "Listeners barrel path",
        registrationDefaults.listenersIndexPath,
    )
    .option("--eventEnumPath <eventEnumPath>", "EventName enum path", registrationDefaults.eventEnumPath)
    .option(
        "--eventsInterfacePath <eventsInterfacePath>",
        "EventsInterface path",
        registrationDefaults.eventsInterfacePath,
    )
    .option("--eventPayloadType <type>", "EventsInterface payload type", registrationDefaults.eventPayloadType)
    .option("--typeImport <statement>", "Explicit import statement to insert (repeatable)", collect, [])
    .description("Scaffold an EventListener class; with --register, ensures the event contract exists first")
    .version("0.1.1")
    .action(async (listenerName: string, options: MakeListenerOptions) => make.generateListener(listenerName, options));

program
    .command("make:config")
    .name("make:config")
    .argument("<configName>", "Config key name (PascalCase, converted to CONST_CASE automatically)")
    .option("-v, --validator <validator>", "Zod validator expression", "zod.string()")
    .addOption(registerOption("Enable post-scaffold registration (ConfigName enum + .env.example)"))
    .addOption(noRegisterOption())
    .option("--configEnumPath <configEnumPath>", "ConfigName enum path", registrationDefaults.configEnumPath)
    .option(
        "--configValidatorPath <configValidatorPath>",
        "Path to file with configValidator = zod.object({...})",
        "./src/Configs/Config.ts",
    )
    .option("--envExamplePath <envExamplePath>", ".env.example path", registrationDefaults.envExamplePath)
    .option("--typeImport <statement>", "Explicit import statement to insert (repeatable)", collect, [])
    .description("Register a new config entry in ConfigName enum, configValidator object and .env.example")
    .version("0.1.1")
    .action(async (configName: string, options: MakeConfigOptions) => make.generateConfig(configName, options));

program
    .command("remove:config")
    .name("remove:config")
    .argument("<configNames...>", "Config keys to remove, spelled as in make:config")
    .option("--configEnumPath <configEnumPath>", "ConfigName enum path", registrationDefaults.configEnumPath)
    .option(
        "--configValidatorPath <configValidatorPath>",
        "Path to file with configValidator = zod.object({...})",
        "./src/Configs/Config.ts",
    )
    .option("--envExamplePath <envExamplePath>", ".env.example path", registrationDefaults.envExamplePath)
    .option("--envPath <envPath>", "Local .env path", "./.env")
    .option("--testSetupPath <testSetupPath>", "File with the test defaults", "./tests/setup/bootstrap.ts")
    .option("--rootPath <rootPath>", "Folder scanned for readers and leftover mentions", ".")
    .option("--force", "Remove even when code still reads ConfigName.KEY", false)
    .description("Remove config keys from ConfigName, configValidator, test defaults, .env.example and .env")
    .version("0.1.1")
    .action(async (configNames: string[], options: RemoveConfigOptions) => make.removeConfig(configNames, options));

program
    .command("make:exception")
    .name("make:exception")
    .argument("<exceptionName>", "ExceptionName")
    .option("-u, --isUnknown", "UnknownException", false)
    .option(pathOption, "Destination Exception Path", commandPathsDefaults.exceptions)
    .description("Create Exception file example")
    .version("0.1.1")
    .action(
        async (exceptionName: string, options: MakeExceptionOptions) => make.generateException(exceptionName, options),
    );

/** Folders of an ODG API (Stanley-API template). */
const apiLayout = {
    services: "./src/app/Services/",
    servicesTests: "./tests/unit/Services/",
    routes: "./src/Http/Routes/",
    routesTests: "./tests/unit/Http/Routes/",
    validators: "./src/Validators/",
    interfaces: "./src/Interfaces/",
    middlewares: "./src/Http/Middlewares/",
    middlewaresTests: "./tests/unit/Http/",
};

program
    .command("make:service")
    .name("make:service")
    .argument("<serviceName>", "Service base name (Clock → ClockService)")
    .option(pathOption, "Destination Service Path", apiLayout.services)
    .option("--request", "The class injects a RequestContainer binding: no scope instead of Singleton", false)
    .option(
        "--containerEnumPath <containerEnumPath>",
        "ContainerName enum path",
        registrationDefaults.containerEnumPath,
    )
    .option(
        "--containerInterfacePath <containerInterfacePath>",
        "ContainerInterface path",
        registrationDefaults.containerInterfacePath,
    )
    .description("API: Service class + ContainerName (// Services) + ContainerInterface + barrel + unit test")
    .action(async (serviceName: string, options: Omit<MakeServiceOptions, "testPath">) => make.generateService(
        serviceName,
        { ...options, testPath: apiLayout.servicesTests },
    ));

program
    .command("make:route")
    .name("make:route")
    .argument("<feature>", "Feature name (router namespace, camelCase: order → Routes/order.ts)")
    .option("--service", "Also scaffold <Feature>Service (make:service), typed by the feature Interface", false)
    .addOption(
        new Option("--method <method>", "HTTP method of the procedure")
            .choices([ "GET", "POST", "PUT", "PATCH", "DELETE" ])
            .default("GET"),
    )
    .option("--path <path>", "HTTP path of the procedure (default: /<feature>)")
    .description("API: oRPC route (procedures only) + validator + interface + barrels + router line + test")
    .action(async (feature: string, options: { method: HttpMethodType; path?: string; service: boolean }) => {
        await make.generateRoute(feature, {
            ...options,
            routesPath: apiLayout.routes,
            validatorsPath: apiLayout.validators,
            interfacesPath: apiLayout.interfaces,
            testPath: apiLayout.routesTests,
            serviceOptions: {
                path: apiLayout.services,
                testPath: apiLayout.servicesTests,
                containerEnumPath: registrationDefaults.containerEnumPath,
                containerInterfacePath: registrationDefaults.containerInterfacePath,
            },
        });
    });

program
    .command("make:middleware")
    .name("make:middleware")
    .argument("<middlewareName>", "Middleware base name (RequestTiming → RequestTimingMiddleware)")
    .description("API: pipeline MiddlewareInterface class + barrel + test; prints where to add it in HttpServer")
    .action(async (middlewareName: string) => make.generateMiddleware(middlewareName, {
        path: apiLayout.middlewares,
        testPath: apiLayout.middlewaresTests,
    }));

program.parse();
