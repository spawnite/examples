# Juice Island audio

Spawnite made `island-theme.mp3` with Google Lyria. The [asset catalog](../catalog.json) records the prompt, interaction ID and platform licence.

The take runs at about 104.2 beats per minute in 4/4. The cut starts just before bar 8 and ends before the outro. The last bar fades into the first over 2.303 seconds, leaving a 32-bar loop.

The loudness measurements come from the crossfaded audio. The 0.4 dB gain compensates for the MP3 encoder so the decoded file measures −18.0 LUFS.

```sh
ffmpeg -i juice-island-take-1.mp3 \
    -filter_complex "[0]atrim=16.159:92.15625,asetpts=PTS-STARTPTS,asplit=3[a][b][c];
        [a]atrim=0:2.303,asetpts=PTS-STARTPTS,afade=t=in:d=2.303:curve=qsin[in];
        [b]atrim=73.69425:75.99725,asetpts=PTS-STARTPTS,afade=t=out:d=2.303:curve=qsin[out];
        [in][out]amix=inputs=2:normalize=0[head];
        [c]atrim=2.303:73.69425,asetpts=PTS-STARTPTS[mid];
        [head][mid]concat=n=2:v=0:a=1,
        loudnorm=I=-18:TP=-1.5:LRA=11:measured_I=-12.76:measured_TP=2.68:measured_LRA=1.90:measured_thresh=-22.76:linear=true,volume=0.4dB[o]" \
    -map "[o]" -ar 44100 -ac 2 -c:a libmp3lame -b:a 128k island-theme.mp3
```

## Market effects

Spawnite synthesized all twelve effects from oscillators and filtered noise on 2026-12-21. They use no recorded samples. Each effect has a platform licence and its own entry in the [catalog](../catalog.json).

To rebuild the effects, install FFmpeg with the LAME encoder and run `node sounds/market.ts` from the game folder with Node.js 24. The script writes mono MP3 files at 44.1 kHz and 112 kbps. It leaves the theme alone.

The score in `sounds/market.ts` gives each layer a start time, gain, initial frequency, decay, optional final frequency, glide and attack. Times are in milliseconds. Negative frequencies set the centre of a noise band in hertz.

The script balances each effect by its loudest 50 ms and limits the peak before encoding. [The market mix](../../../src/market/cues/sound.ts) sets playback levels and pitch for each action. The pour and the cap play separately so the cap follows the actual bottle.
