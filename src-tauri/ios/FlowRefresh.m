#import "FlowRefresh.h"
#import <BackgroundTasks/BackgroundTasks.h>

/// Also in Info.ios.plist. Sideloading changes the bundle id but not this list.
static NSString *const kRefreshTask = @"dev.redshark.flow.refresh";
static void (*gRun)(void);
static BGTask *gTask;

/// Main thread only, so a task that expires as it finishes is completed once.
static void FlowEndTask(BOOL success) {
    BGTask *task = gTask;
    gTask = nil;
    [task setTaskCompletedWithSuccess:success];
}

@interface FlowRefresh : NSObject
@end

@implementation FlowRefresh
/// iOS throws when a handler is registered after the launch, so it is before `main`.
+ (void)load {
    [BGTaskScheduler.sharedScheduler registerForTaskWithIdentifier:kRefreshTask
                                                        usingQueue:dispatch_get_main_queue()
                                                     launchHandler:^(BGTask *task) {
                                                       gTask = task;
                                                       task.expirationHandler = ^{
                                                         dispatch_async(dispatch_get_main_queue(), ^{
                                                           if (gTask == task) FlowEndTask(NO);
                                                         });
                                                       };
                                                       if (gRun) gRun();
                                                     }];
}
@end

void flow_refresh_start(void (*run)(void)) {
    dispatch_async(dispatch_get_main_queue(), ^{
      gRun = run;
      if (gTask) run();
    });
}

void flow_refresh_done(bool success) {
    dispatch_async(dispatch_get_main_queue(), ^{
      FlowEndTask(success);
    });
}

void flow_refresh_plan(double seconds) {
    if (seconds < 0) {
        [BGTaskScheduler.sharedScheduler cancelTaskRequestWithIdentifier:kRefreshTask];
        return;
    }
    BGAppRefreshTaskRequest *request = [[BGAppRefreshTaskRequest alloc] initWithIdentifier:kRefreshTask];
    request.earliestBeginDate = [NSDate dateWithTimeIntervalSinceNow:seconds];
    NSError *error;
    if (![BGTaskScheduler.sharedScheduler submitTaskRequest:request error:&error]) {
        // Refused in the simulator and with Background App Refresh turned off.
        NSLog(@"Flow: no background check: %@", error.localizedDescription);
    }
}
