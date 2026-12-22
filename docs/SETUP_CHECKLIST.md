# iPhone development setup

Use a Mac with Xcode, the iOS simulator runtime and XcodeGen installed. The app targets iOS 17 or newer. Some on-device generation features need iOS 26 and compatible hardware.

From the repository root, generate the project and build the simulator target.

```sh
cd ios
xcodegen generate
xcodebuild -project Notepad.xcodeproj -scheme Notepad -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

For hardware testing, open the generated project, select the signing team and a paired iPhone, and run the Notepad scheme. Grant microphone and speech permissions when prompted. Follow the [device test plan](DEVICE_TESTS.md).

For logic checks without Xcode, use `ios/scripts/check-core.sh`. The [architecture notes](ARCHITECTURE.md) distinguish implemented behaviours from proposed changes.
