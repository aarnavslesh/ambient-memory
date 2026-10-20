import cv2

cap = cv2.VideoCapture(0)

if not cap.isOpened():
    print("Could not open webcam!")
    exit()

print("Webcam opened! Press 'q' to quit.")

while True:
    success, frame = cap.read()
    if not success:
        print("Failed to grab frame")
        break
    cv2.imshow("Ambient Memory - Webcam Feed", frame)
    if cv2.waitKey(1) & 0xFF == ord('q'):
        break

cap.release()
cv2.destroyAllWindows()
print("Done!")

