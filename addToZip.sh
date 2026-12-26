#!/bin/bash
rm pi-team.zip
zip -r -xnode_modules/* -xaddToZip.* ./pi-team.zip ./*
