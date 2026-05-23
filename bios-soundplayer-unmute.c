#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

#include <sound/asound.h>

static int is_target_control(const char *name) {
    return strstr(name, "Speaker Playback") ||
           strstr(name, "Headphone Playback") ||
           strstr(name, "Beep Playback");
}

static int set_control(int fd, const struct snd_ctl_elem_id *id) {
    struct snd_ctl_elem_info info;
    struct snd_ctl_elem_value value;
    const char *name = (const char *)id->name;

    memset(&info, 0, sizeof(info));
    info.id = *id;
    if (ioctl(fd, SNDRV_CTL_IOCTL_ELEM_INFO, &info) < 0) {
        fprintf(stderr, "info failed for %s: %s\n", name, strerror(errno));
        return -1;
    }

    memset(&value, 0, sizeof(value));
    value.id = *id;
    if (ioctl(fd, SNDRV_CTL_IOCTL_ELEM_READ, &value) < 0) {
        fprintf(stderr, "read failed for %s: %s\n", name, strerror(errno));
        return -1;
    }

    printf("%s index=%u", name, id->index);

    if (!(info.access & SNDRV_CTL_ELEM_ACCESS_WRITE)) {
        printf(" read-only\n");
        return 0;
    }

    if (info.type == SNDRV_CTL_ELEM_TYPE_BOOLEAN) {
        for (unsigned int i = 0; i < info.count && i < 128; i++) {
            value.value.integer.value[i] = 1;
        }
        printf(" -> on");
    } else if (info.type == SNDRV_CTL_ELEM_TYPE_INTEGER) {
        for (unsigned int i = 0; i < info.count && i < 128; i++) {
            value.value.integer.value[i] = info.value.integer.max;
        }
        printf(" -> %ld", info.value.integer.max);
    } else {
        printf(" skipped\n");
        return 0;
    }

    if (ioctl(fd, SNDRV_CTL_IOCTL_ELEM_WRITE, &value) < 0) {
        fprintf(stderr, "\nwrite failed for %s: %s\n", name, strerror(errno));
        return -1;
    }

    printf("\n");
    return 0;
}

int main(int argc, char **argv) {
    const char *device = argc > 1 ? argv[1] : "/dev/snd/controlC0";
    struct snd_ctl_elem_list list;
    int fd = open(device, O_RDWR);
    int rc = 0;

    if (fd < 0) {
        fprintf(stderr, "open %s failed: %s\n", device, strerror(errno));
        return 1;
    }

    memset(&list, 0, sizeof(list));
    if (ioctl(fd, SNDRV_CTL_IOCTL_ELEM_LIST, &list) < 0) {
        fprintf(stderr, "list count failed: %s\n", strerror(errno));
        close(fd);
        return 1;
    }

    struct snd_ctl_elem_id *ids = calloc(list.count, sizeof(*ids));
    if (!ids) {
        perror("calloc");
        close(fd);
        return 1;
    }

    list.space = list.count;
    list.pids = ids;
    if (ioctl(fd, SNDRV_CTL_IOCTL_ELEM_LIST, &list) < 0) {
        fprintf(stderr, "list ids failed: %s\n", strerror(errno));
        free(ids);
        close(fd);
        return 1;
    }

    for (unsigned int i = 0; i < list.used; i++) {
        if (is_target_control((const char *)ids[i].name) && set_control(fd, &ids[i]) < 0) {
            rc = 1;
        }
    }

    free(ids);
    close(fd);
    return rc;
}
