#import "AppDelegate.h"

#import <React/RCTBundleURLProvider.h>

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  self.moduleName = @"chaisto";
  self.initialProps = @{};

  return [super application:application didFinishLaunchingWithOptions:launchOptions];
}

- (NSURL *)sourceURLForBridge:(RCTBridge *)bridge
{
  return [self bundleURL];
}

- (NSURL *)bundleURL
{
#if DEBUG
  return [[RCTBundleURLProvider sharedSettings] jsBundleURLForBundleRoot:@"index"];
#else
  return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
#endif
}

@end

#pragma mark - Scene lifecycle

// From the iOS 26 SDK onward UIKit refuses to launch an app that has not
// adopted UIScene, and once adopted it ignores UIApplicationDelegate.window —
// which is the window RCTAppDelegate builds in didFinishLaunchingWithOptions,
// so the app came up black. React Native 0.73 has no scene support of its own,
// so this adopts the lifecycle in the thinnest way that works: take the window
// the app delegate already made and attach it to the scene. Everything else,
// the bridge included, carries on through AppDelegate as before.
//
// Declared here rather than in its own file so the Xcode target needs no new
// build-phase entry. Info.plist names it in UISceneDelegateClassName.
@interface SceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end

@implementation SceneDelegate

- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
                 options:(UISceneConnectionOptions *)connectionOptions
{
  if (![scene isKindOfClass:[UIWindowScene class]]) {
    return;
  }

  AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;
  UIWindow *window = appDelegate.window;
  if (window == nil) {
    return;
  }

  window.windowScene = (UIWindowScene *)scene;
  self.window = window;
  [window makeKeyAndVisible];
}

@end
