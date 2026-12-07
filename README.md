# Cycling Coach

Cycling Coach runs locally on your Mac. Ride **The Switchback**, a 20-minute indoor class with spoken cues, build your own workout, or import one from Intervals.icu. Try a class in demo mode or connect a compatible Bluetooth FTMS trainer for automatic resistance. Music is optional.

![Workout picker comparing the power zones in The Switchback and an imported threshold workout.](docs/screenshots/workout-picker.png)

## Run on Mac

You need Google Chrome and Node.js 20 or later with npm. To check your Node.js version, open Terminal and run `node --version`. If the command is missing or the version is below 20, install Node.js with npm and reopen Terminal.

1. Open Terminal in the `cycling-coach` folder that contains `package.json`. For example, if you keep the project in `~/development`, run `cd ~/development/cycling-coach`.
2. Start the server. The app uses Node’s built-in modules, so you can skip `npm install`.

   ```sh
   npm start
   ```

3. Open [Cycling Coach](http://localhost:4173) in Chrome and select **Start demo ride**. You should hear the coach and see the first section count down. Demo mode works without a trainer.
4. Keep Terminal open while you ride. Press **Control-C** in Terminal to stop the server. To ride again, run `npm start` from the same folder.

If Terminal reports `EADDRINUSE`, another process is using port 4173. If Cycling Coach is already open at the link above, use it. Otherwise, run `PORT=4174 npm start` and open [Cycling Coach on port 4174](http://localhost:4174).

## Run on Android

Start the server on your Mac as described above. Install Android SDK Platform Tools on the Mac, enable USB debugging on the phone, and connect it with a USB data cable. In a second Terminal window, run `adb devices` and accept the debugging prompt on the phone. Then run the following command, using the same port as the Mac server on both sides.

```sh
adb reverse tcp:4173 tcp:4173
```

Open **http://localhost:4173** in Chrome on the phone and keep the USB cable connected. The phone pairs directly with the trainer. You can also serve the contents of `public/` from an HTTPS static host. An ordinary HTTP address on your Wi-Fi network lacks the secure context Chrome requires for Bluetooth.

## Ride

![Ride graph showing power in white and heart rate in pink over the target power blocks.](docs/screenshots/demo-ride.png)

In this 30-second ERG check with simulated sensors, power rises toward the higher target, then drops as recovery begins. Heart rate uses the BPM scale shown below the graph.

1. Use **Start demo ride** to try the class. Starting a ride opens a compact view with the section timer, coach cue, and ride controls. Select **Class details** to see the plan, manage music, or skip a section while you ride. Pausing returns you to the studio.
2. For a live ride, update your KICKR through the Wahoo app, close other apps that control it, wake it by pedaling, and select **Connect trainer**. Start the ride when ready.
3. Enter your **Estimated FTP** (functional threshold power) in watts under **Class plan**. The plan shows each section’s target. The six sections use 50%, 70%, 80%, 50%, 90%, and 45% of FTP. In ERG mode the trainer adjusts resistance to hold those watts. Targets round to the steps and limits the trainer supports. Pause to edit your FTP, or clear it to return to resistance levels. The browser saves your estimate on this device.
4. With FTP blank, or on a trainer that only controls grade or resistance, the trainer follows each section’s programmed load. Load changes one step at a time. The app prefers simulated grade (0–5%) and can use the lowest quarter of the trainer's reported direct resistance range.
5. Pause before leaving the tab. The app also pauses when the tab goes into the background. A Bluetooth drop pauses the class and requires you to reconnect and resume. If the connection breaks, the app cannot confirm or change the brake setting until it reconnects.
6. Use **Voice on/off** to toggle spoken cues. Use **Preview voice** to hear the current section before you ride. The coach names each section and calls out the next one with 30 and 10 seconds to go. The ride console shows target watts and RPM. It lowers the music while the coach speaks. If a clip fails to load, it can use the device voice for that cue.

### Test trainer control

Select **1-minute ERG check**, enter your FTP, and connect the trainer. The first 30 seconds stay at 45% of FTP so you can get on and start pedaling. The target rises to 80% for 15 seconds, then returns to 45% for the last 15. The console shows the trainer’s reply to each target request beside your measured three-second power. Demo mode simulates the ride.

### Review a ride

Choose **View ride summary** when you finish or end a ride early. **Ride history** lets you reopen earlier rides. Each summary includes the graph, riding time, average power and heart rate, and time in each power zone. The app samples the three-second readings once per ride second. It counts zero watts, skips missing readings, and uses the FTP in effect at each sample for zone time. The timer excludes pauses and skipped sections. Demo rides carry a demo label.

The Mac server saves completed rides under `rides/` in the project. Back up this folder to keep your history. Each browser that opens the same server can read it.

### Try a heart-rate monitor

Wear or wake your sensor. In the ride console, select **Connect heart-rate monitor** and choose it in Chrome. You can try this during a demo ride without the trainer. During a ride, open **Class details** to reach the connection button. If your sensor does not appear, check that it broadcasts Bluetooth LE heart rate and disconnect other apps that may be using it. An ANT+-only sensor needs a separate bridge.

During a ride, the workout graph plots power and heart rate over the colored target profile. The lines use the same three-second averages as the console and stop across gaps in sensor readings. Enter your FTP to put the power line and target on the same watt scale. Heart rate has its own BPM scale. The graph stays visible when you pause or finish and clears for the next ride.

The console shows power in watts and heart rate in BPM. Each number averages the readings received in the past three seconds. A dash means there is no fresh reading. Losing the monitor lets the ride continue. The workout still sets its ERG target from your FTP.

## Build a workout

Choose **Build workout**, name your ride, and set the first section. Use **Add section** for warm-ups, steady efforts, ramps, repeated intervals, free rides, or cool-downs. Enter times in minutes and seconds and power as a percentage of FTP. Cadence is optional. The profile updates as you change the sections. **Save workout** adds the ride to your library and selects it in the studio.

## Import a workout

Export a planned cycling workout from Intervals.icu in Zwift (.zwo) format. Under **Workouts**, choose **Import .zwo** and select the file. Review the steps, enter your FTP, and start a demo or connect your trainer. Select a workout card to load its class plan. Each card plots target power over the full ride. Both graphs color the planned target by power zone. The upper limits for Z1 through Z6 are 55%, 75%, 90%, 105%, 120%, and 150% of FTP. Higher targets use Z7. Ramps change color at each zone boundary. The dashed line marks FTP, and stripes mark free-ride sections. The Mac server saves each import as a .zwo file under `workouts/` in the project. Each workout has its own folder, named by a hash of its contents, so matching filenames can coexist and importing the same file twice gives one workout. Back up the whole `workouts/` folder.

Any browser that opens the same Mac server can load the library. Reload to see imports from another browser. Open the app once in each browser profile that holds older imports so it can copy them to the Mac. Check that the workouts appear in a second browser before clearing the original browser’s data. A static host without the Mac server saves imports in browser storage and labels them as browser-only. FTP and the last selected workout are still per-browser settings.

The importer reads timed warm-ups, ramps, steady efforts, repeated efforts and recoveries, cool-downs, and free rides. The preview shows cadence when the file specifies it. Ramps change the ERG target over time. For a steady power range, the plan shows the range and ERG uses its midpoint. Cool-downs run from the higher power to the lower power. Free-ride steps release ERG and use flat grade or minimum resistance. Repeated efforts and recoveries share a song until it ends. For steady steps and repeated intervals, the recorded coach names the target power zone at the start and in the preceding countdown. Warm-ups, ramps, cool-downs, and free rides keep their own cues. It skips text notes in the file.

## Music

Open **Audio levels** in the music library to set coach volume, music volume, and the share of music volume to keep during a cue. For example, 30% keeps music at roughly one third of its usual level while the coach speaks. The browser remembers your settings.

If your copy includes a playlist in `personal-music/`, the Mac server streams those tracks to the ride, including on Android over USB. Git ignores that folder. To use your own FLAC files, open **Music library** and select **Add music**.

Select **Add music** and choose local audio files that Chrome can decode. The app estimates BPM and looks for a repeated passage with a lift in energy to mark a likely chorus. It saves each file in this browser's IndexedDB. Set a mood and correct the BPM or chorus time if needed. The mix favors a matching beat and mood and rotates through eligible songs before repeating. All sections skip tracks tagged **Easy**. Warm-ups and recoveries favor the **Drive** mood. On section changes, the old song plays until the new one starts, then the two overlap for up to four seconds. Both dip under spoken cues. If a song covers a whole section from the start, the intro plays. For shorter songs and mid-section changes, the app starts about four bars ahead of the chorus and shortens the lead-in when time is tight. Without a usable marker it plays the intro. Pausing keeps your place in the song. A track at 150 BPM can suit a 75 RPM climb. The app lowers the music during voice cues. During a climb it can cue an optional standing interval at a chorus marker (seconds from the start of the song) or use the class timer. **Remove** deletes a browser import or hides a class track in this browser. Music stays on the device where you import it.

## Develop

Run `npm test` for the ride, music and Bluetooth protocol checks. Edit `public/ride.js` to change class timing, targets, and cues. `public/trainer.js` handles FTMS control, and `public/music.js` handles song storage, tempo and playback.

Compatibility references: [KICKR v4 firmware](https://support.wahoofitness.com/hc/en-us/articles/360000219840-KICKR-v4-2018-Firmware-Release-Notes), [KICKR v5 firmware](https://support.wahoofitness.com/hc/en-us/articles/360016826680-KICKR-v5-2020-Firmware-Release-Notes), [Chrome Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth).

### Coach audio

The browser plays the bundled Kokoro audio in `public/voice/`. Mac and Android use the same audio. The index stores the start and length of each cue in seconds.

To rebuild the clips after editing cues, install `sherpa-onnx==1.12.26`, `numpy` and `soundfile` in a Python build environment and run `python scripts/render-voice.py /path/to/kokoro-int8-en-v0_19`. The script uses speaker 0 of the English Kokoro model. [Model download](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-en-v0_19.tar.bz2)
